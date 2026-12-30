import com.sun.source.doctree.*;
import com.sun.source.tree.*;
import com.sun.source.util.DocTrees;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreePath;
import java.io.*;
import java.lang.module.ModuleDescriptor;
import java.lang.module.ModuleFinder;
import java.lang.module.ModuleReference;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import javax.lang.model.element.Modifier;
import javax.tools.*;

/**
 * Extracts exported Java SE API signatures and Javadoc comments directly from
 * $JAVA_HOME/lib/src.zip into compact JSON catalogs for instant IDE completions,
 * auto-imports, parameter info, and Quick Documentation.
 */
public class JdkDocExtractor {

  static class ZipJavaFile extends SimpleJavaFileObject {
    final String content;
    final String moduleName;
    final String pkgName;
    final String simpleName;

    ZipJavaFile(String entryName, String moduleName, String pkgName, String simpleName, String content) {
      super(URI.create("string:///" + entryName), Kind.SOURCE);
      this.content = content;
      this.moduleName = moduleName;
      this.pkgName = pkgName;
      this.simpleName = simpleName;
    }

    @Override
    public CharSequence getCharContent(boolean ignoreEncodingErrors) {
      return content;
    }
  }

  static final Set<String> FRONTEND_PACKAGES = Set.of(
      "java.lang",
      "java.lang.reflect",
      "java.lang.annotation",
      "java.util",
      "java.util.concurrent",
      "java.util.concurrent.atomic",
      "java.util.concurrent.locks",
      "java.util.function",
      "java.util.regex",
      "java.util.stream",
      "java.io",
      "java.nio",
      "java.nio.charset",
      "java.nio.file",
      "java.math",
      "java.net",
      "java.net.http",
      "java.time",
      "java.time.format",
      "java.text",
      "java.sql",
      "java.security",
      "javax.crypto",
      "javax.net.ssl"
  );

  static int packagePriority(String pkg) {
    return switch (pkg) {
      case "java.util" -> 100;
      case "java.util.stream" -> 96;
      case "java.util.concurrent" -> 94;
      case "java.util.concurrent.atomic", "java.util.concurrent.locks" -> 92;
      case "java.util.function" -> 90;
      case "java.util.regex" -> 88;
      case "java.io" -> 86;
      case "java.nio.file" -> 84;
      case "java.nio.charset", "java.nio" -> 82;
      case "java.time", "java.time.format" -> 80;
      case "java.math" -> 78;
      case "java.net.http" -> 76;
      case "java.net" -> 74;
      case "java.text" -> 72;
      case "java.sql" -> 68;
      case "java.lang.reflect", "java.lang.annotation" -> 66;
      case "java.security", "javax.crypto", "javax.net.ssl" -> 62;
      default -> {
        if (pkg.startsWith("java.awt") || pkg.startsWith("javax.swing")) yield 10;
        if (pkg.startsWith("org.omg") || pkg.startsWith("javax.accessibility")) yield 5;
        if (pkg.startsWith("java.")) yield 45;
        if (pkg.startsWith("javax.")) yield 30;
        yield 20;
      }
    };
  }

  static String cleanDocHtml(String raw) {
    if (raw == null || raw.isEmpty()) return "";
    String s = raw;
    // Inline Javadoc tags: {@code x}, {@literal x}, {@link pkg.Type#m label}, {@value x}
    s = s.replaceAll("\\{@(?:code|literal|value)\\s+([^}]*)\\}", "$1");
    s = Pattern.compile("\\{@link(?:plain)?\\s+([^}\\s]+)(?:\\s+([^}]*))?\\}")
        .matcher(s)
        .replaceAll(mr -> {
          String label = mr.group(2);
          String target = (label != null && !label.isBlank()) ? label.trim() : mr.group(1).trim();
          int hash = target.indexOf('#');
          if (hash == 0) return Matcher.quoteReplacement(target.substring(1));
          int lastDot = target.lastIndexOf('.');
          if (lastDot >= 0 && (hash < 0 || lastDot < hash)) {
            target = target.substring(lastDot + 1);
          }
          return Matcher.quoteReplacement(target.replace('#', '.'));
        });
    s = s.replaceAll("\\{@docRoot\\}", "");
    s = s.replaceAll("(?i)<(?:p|br|li|tr|div|h[1-6])\\b[^>]*>", "\n");
    s = s.replaceAll("(?i)</(?:p|li|tr|div|pre|ul|ol|blockquote|h[1-6])>", "\n");
    s = s.replaceAll("<[^>]+>", "");
    s = s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ");
    s = s.replaceAll("[ \\t\\r]+", " ");
    s = s.replaceAll(" *\\n *", "\n");
    s = s.replaceAll("\\n{3,}", "\n\n").trim();
    return s;
  }

  static String firstSentence(String doc) {
    if (doc == null || doc.isEmpty()) return "";
    String singleLine = doc.replace('\n', ' ').replaceAll("\\s{2,}", " ").trim();
    Matcher m = Pattern.compile("^(.*?\\.)(?:\\s|$)").matcher(singleLine);
    String res = m.find() ? m.group(1) : singleLine;
    if (res.length() > 160) res = res.substring(0, 157).trim() + "...";
    return res;
  }

  static String formatFullDoc(DocCommentTree dct) {
    if (dct == null) return "";
    StringBuilder sb = new StringBuilder();
    String body = dct.getFullBody().stream().map(Object::toString).collect(Collectors.joining());
    String cleanBody = cleanDocHtml(body);
    if (!cleanBody.isEmpty()) sb.append(cleanBody);

    List<String> params = new ArrayList<>();
    String returns = "";
    List<String> throwsList = new ArrayList<>();
    for (DocTree tag : dct.getBlockTags()) {
      if (tag instanceof ParamTree pt) {
        String pDesc = cleanDocHtml(pt.getDescription().stream().map(Object::toString).collect(Collectors.joining()));
        if (!pDesc.isEmpty()) params.add(pt.getName() + " - " + pDesc);
      } else if (tag instanceof com.sun.source.doctree.ReturnTree rt) {
        returns = cleanDocHtml(rt.getDescription().stream().map(Object::toString).collect(Collectors.joining()));
      } else if (tag instanceof ThrowsTree tt) {
        String tDesc = cleanDocHtml(tt.getDescription().stream().map(Object::toString).collect(Collectors.joining()));
        throwsList.add(tt.getExceptionName() + (tDesc.isEmpty() ? "" : " - " + tDesc));
      }
    }
    if (!params.isEmpty()) {
      sb.append("\nParams: ").append(String.join("; ", params));
    }
    if (!returns.isEmpty()) {
      sb.append("\nReturns: ").append(returns);
    }
    if (!throwsList.isEmpty()) {
      sb.append("\nThrows: ").append(String.join("; ", throwsList));
    }
    String result = sb.toString().trim();
    if (result.length() > 900) result = result.substring(0, 897).trim() + "...";
    return result;
  }

  static String formatTypeTree(Tree t) {
    if (t == null) return "void";
    String s = t.toString().replaceAll("@[\\w$.]+(?:\\([^)]*\\))?\\s*", "");
    s = s.replaceAll("\\s+", " ").replace(" ...", "...").trim();
    return s;
  }

  static String formatParams(List<? extends VariableTree> params) {
    if (params == null || params.isEmpty()) return "";
    List<String> parts = new ArrayList<>(params.size());
    for (int i = 0; i < params.size(); i++) {
      VariableTree v = params.get(i);
      String typeStr = formatTypeTree(v.getType());
      if (i == params.size() - 1 && v.toString().contains("...") && typeStr.endsWith("[]")) {
        typeStr = typeStr.substring(0, typeStr.length() - 2) + "...";
      }
      parts.add(typeStr + " " + v.getName());
    }
    return String.join(", ", parts);
  }

  static String simpleTypeName(Tree t) {
    if (t == null) return "";
    String s = formatTypeTree(t);
    int lt = s.indexOf('<');
    if (lt >= 0) s = s.substring(0, lt);
    int dot = s.lastIndexOf('.');
    if (dot >= 0) s = s.substring(dot + 1);
    return s.trim();
  }

  static String jsonStr(String s) {
    if (s == null) return "null";
    StringBuilder sb = new StringBuilder(s.length() + 4);
    sb.append('"');
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"' -> sb.append("\\\"");
        case '\\' -> sb.append("\\\\");
        case '\n' -> sb.append("\\n");
        case '\r' -> sb.append("\\r");
        case '\t' -> sb.append("\\t");
        default -> {
          if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
          else sb.append(c);
        }
      }
    }
    sb.append('"');
    return sb.toString();
  }

  public static void main(String[] args) throws Exception {
    if (args.length < 2) {
      System.err.println("Usage: JdkDocExtractor <frontendCatalogOut.json> <backendFullDocsOut.json> [srcZipPath]");
      System.exit(1);
    }
    Path frontendOut = Paths.get(args[0]);
    Path backendOut = Paths.get(args[1]);
    String srcZipPath = args.length >= 3 ? args[2] : (System.getProperty("java.home") + File.separator + "lib" + File.separator + "src.zip");
    Path zipFilePath = Paths.get(srcZipPath);
    if (!Files.isRegularFile(zipFilePath)) {
      System.err.println("src.zip not found: " + zipFilePath);
      System.exit(2);
    }

    // Collect publicly exported packages per JDK module
    Map<String, String> exportedPkgToModule = new HashMap<>();
    for (ModuleReference ref : ModuleFinder.ofSystem().findAll()) {
      ModuleDescriptor desc = ref.descriptor();
      String modName = desc.name();
      if (!(modName.startsWith("java.") || modName.equals("jdk.httpserver") || modName.equals("jdk.jshell"))) continue;
      for (ModuleDescriptor.Exports exp : desc.exports()) {
        if (exp.isQualified()) continue;
        String pkg = exp.source();
        if (pkg.startsWith("java.") || pkg.startsWith("javax.") || pkg.startsWith("org.w3c.") || pkg.startsWith("org.xml.")) {
          exportedPkgToModule.putIfAbsent(pkg, modName);
        }
      }
    }

    List<ZipJavaFile> files = new ArrayList<>();
    try (ZipFile zf = new ZipFile(zipFilePath.toFile())) {
      Enumeration<? extends ZipEntry> entries = zf.entries();
      while (entries.hasMoreElements()) {
        ZipEntry e = entries.nextElement();
        String name = e.getName();
        if (!name.endsWith(".java") || name.endsWith("module-info.java") || name.endsWith("package-info.java")) continue;
        int slash = name.indexOf('/');
        if (slash <= 0) continue;
        String modName = name.substring(0, slash);
        String rel = name.substring(slash + 1);
        int lastSlash = rel.lastIndexOf('/');
        if (lastSlash <= 0) continue;
        String pkgName = rel.substring(0, lastSlash).replace('/', '.');
        String expectedMod = exportedPkgToModule.get(pkgName);
        if (expectedMod == null) continue;
        String simpleName = rel.substring(lastSlash + 1, rel.length() - 5);
        String text = new String(zf.getInputStream(e).readAllBytes(), StandardCharsets.UTF_8);
        files.add(new ZipJavaFile(name, modName, pkgName, simpleName, text));
      }
    }

    JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
    JavacTask task = (JavacTask) compiler.getTask(null, null, d -> {}, List.of("-proc:none"), null, files);
    DocTrees docs = DocTrees.instance(task);
    Iterable<? extends CompilationUnitTree> units = task.parse();

    Map<String, String> importsMap = new TreeMap<>();
    Map<String, Integer> importsRank = new HashMap<>();

    // Type records keyed by qualifiedName
    record MethodRec(String name, String ret, String params, int isStatic, String shortDoc, String fullDoc) {}
    record FieldRec(String name, String type, int isStatic, String shortDoc, String fullDoc) {}
    record CtorRec(String params, String shortDoc, String fullDoc) {}
    record ClassRec(
        String qualified, String simple, String pkg, String mod, String kind,
        List<String> parents, String shortDoc, String fullDoc,
        List<CtorRec> ctors, List<MethodRec> methods, List<FieldRec> fields
    ) {}

    Map<String, ClassRec> classes = new TreeMap<>();

    int idx = 0;
    for (CompilationUnitTree cu : units) {
      ZipJavaFile jf = files.get(idx++);
      for (Tree td : cu.getTypeDecls()) {
        if (!(td instanceof ClassTree ct)) continue;
        if (!ct.getModifiers().getFlags().contains(Modifier.PUBLIC)) continue;
        String simple = ct.getSimpleName().toString();
        if (simple.isEmpty()) continue;
        String qualified = jf.pkgName + "." + simple;
        String kind = switch (ct.getKind()) {
          case INTERFACE -> "interface";
          case ENUM -> "enum";
          case ANNOTATION_TYPE -> "@interface";
          case RECORD -> "record";
          default -> "class";
        };
        boolean isInterface = ct.getKind() == Tree.Kind.INTERFACE || ct.getKind() == Tree.Kind.ANNOTATION_TYPE;

        if (!"java.lang".equals(jf.pkgName)) {
          int rank = packagePriority(jf.pkgName);
          int prev = importsRank.getOrDefault(simple, -1);
          if (rank > prev) {
            importsRank.put(simple, rank);
            importsMap.put(simple, qualified);
          }
        }

        List<String> parents = new ArrayList<>();
        String ext = simpleTypeName(ct.getExtendsClause());
        if (!ext.isEmpty() && !"Object".equals(ext)) parents.add(ext);
        for (Tree impl : ct.getImplementsClause()) {
          String iname = simpleTypeName(impl);
          if (!iname.isEmpty()) parents.add(iname);
        }

        TreePath clsPath = new TreePath(new TreePath(cu), ct);
        String clsFullDoc = formatFullDoc(docs.getDocCommentTree(clsPath));
        String clsShortDoc = firstSentence(clsFullDoc);

        List<CtorRec> ctors = new ArrayList<>();
        List<MethodRec> methods = new ArrayList<>();
        List<FieldRec> fields = new ArrayList<>();

        for (Tree mem : ct.getMembers()) {
          if (mem instanceof MethodTree mt) {
            Set<Modifier> flags = mt.getModifiers().getFlags();
            boolean isPublic = flags.contains(Modifier.PUBLIC) || (isInterface && !flags.contains(Modifier.PRIVATE));
            if (!isPublic) continue;
            String mFullDoc = formatFullDoc(docs.getDocCommentTree(new TreePath(clsPath, mt)));
            String mShortDoc = firstSentence(mFullDoc);
            String paramsStr = formatParams(mt.getParameters());
            if (mt.getReturnType() == null) {
              ctors.add(new CtorRec(paramsStr, mShortDoc, mFullDoc));
            } else {
              String retType = formatTypeTree(mt.getReturnType());
              int isStatic = flags.contains(Modifier.STATIC) ? 1 : 0;
              methods.add(new MethodRec(mt.getName().toString(), retType, paramsStr, isStatic, mShortDoc, mFullDoc));
            }
          } else if (mem instanceof VariableTree vt) {
            Set<Modifier> flags = vt.getModifiers().getFlags();
            boolean isPublic = flags.contains(Modifier.PUBLIC) || (isInterface && !flags.contains(Modifier.PRIVATE));
            if (!isPublic) continue;
            String fFullDoc = formatFullDoc(docs.getDocCommentTree(new TreePath(clsPath, vt)));
            String fShortDoc = firstSentence(fFullDoc);
            int isStatic = (flags.contains(Modifier.STATIC) || isInterface) ? 1 : 0;
            fields.add(new FieldRec(vt.getName().toString(), formatTypeTree(vt.getType()), isStatic, fShortDoc, fFullDoc));
          }
        }
        classes.put(qualified, new ClassRec(qualified, simple, jf.pkgName, jf.moduleName, kind, parents, clsShortDoc, clsFullDoc, ctors, methods, fields));
      }
    }

    // Write Frontend Compact Catalog
    Files.createDirectories(frontendOut.getParent());
    try (BufferedWriter w = Files.newBufferedWriter(frontendOut, StandardCharsets.UTF_8)) {
      w.write("{\"version\":");
      w.write(jsonStr(String.valueOf(Runtime.version().feature())));
      w.write(",\"imports\":{");
      boolean firstImp = true;
      for (var e : importsMap.entrySet()) {
        if (!firstImp) w.write(',');
        firstImp = false;
        w.write(jsonStr(e.getKey()));
        w.write(':');
        w.write(jsonStr(e.getValue()));
      }
      w.write("},\"classes\":{");
      boolean firstCls = true;
      for (var c : classes.values()) {
        if (!FRONTEND_PACKAGES.contains(c.pkg)) continue;
        if (!firstCls) w.write(',');
        firstCls = false;
        w.write(jsonStr(c.qualified));
        w.write(":{\"m\":");
        w.write(jsonStr(c.mod));
        w.write(",\"k\":");
        w.write(jsonStr(c.kind));
        w.write(",\"s\":[");
        for (int i = 0; i < c.parents.size(); i++) {
          if (i > 0) w.write(',');
          w.write(jsonStr(c.parents.get(i)));
        }
        w.write("],\"d\":");
        w.write(jsonStr(c.shortDoc));
        w.write(",\"c\":[");
        for (int i = 0; i < c.ctors.size(); i++) {
          CtorRec ct = c.ctors.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(ct.params));
          w.write(',');
          w.write(jsonStr(ct.shortDoc));
          w.write(']');
        }
        w.write("],\"f\":[");
        for (int i = 0; i < c.fields.size(); i++) {
          FieldRec fl = c.fields.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(fl.name));
          w.write(',');
          w.write(jsonStr(fl.type));
          w.write(',');
          w.write(String.valueOf(fl.isStatic));
          w.write(',');
          w.write(jsonStr(fl.shortDoc));
          w.write(']');
        }
        w.write("],\"ms\":[");
        for (int i = 0; i < c.methods.size(); i++) {
          MethodRec mt = c.methods.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(mt.name));
          w.write(',');
          w.write(jsonStr(mt.ret));
          w.write(',');
          w.write(jsonStr(mt.params));
          w.write(',');
          w.write(String.valueOf(mt.isStatic));
          w.write(',');
          w.write(jsonStr(mt.shortDoc));
          w.write(']');
        }
        w.write("]}");
      }
      w.write("}}");
    }

    // Write Backend Full Javadoc Catalog (ALL exported java.*/javax.*/org.* classes & full docs)
    Files.createDirectories(backendOut.getParent());
    try (BufferedWriter w = Files.newBufferedWriter(backendOut, StandardCharsets.UTF_8)) {
      w.write("{\"version\":");
      w.write(jsonStr(String.valueOf(Runtime.version().feature())));
      w.write(",\"imports\":{");
      boolean firstImp = true;
      for (var e : importsMap.entrySet()) {
        if (!firstImp) w.write(',');
        firstImp = false;
        w.write(jsonStr(e.getKey()));
        w.write(':');
        w.write(jsonStr(e.getValue()));
      }
      w.write("},\"classes\":{");
      boolean firstCls = true;
      for (var c : classes.values()) {
        if (!firstCls) w.write(',');
        firstCls = false;
        w.write(jsonStr(c.qualified));
        w.write(":{\"m\":");
        w.write(jsonStr(c.mod));
        w.write(",\"k\":");
        w.write(jsonStr(c.kind));
        w.write(",\"s\":[");
        for (int i = 0; i < c.parents.size(); i++) {
          if (i > 0) w.write(',');
          w.write(jsonStr(c.parents.get(i)));
        }
        w.write("],\"d\":");
        w.write(jsonStr(c.fullDoc));
        w.write(",\"c\":[");
        for (int i = 0; i < c.ctors.size(); i++) {
          CtorRec ct = c.ctors.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(ct.params));
          w.write(',');
          w.write(jsonStr(ct.fullDoc));
          w.write(']');
        }
        w.write("],\"f\":[");
        for (int i = 0; i < c.fields.size(); i++) {
          FieldRec fl = c.fields.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(fl.name));
          w.write(',');
          w.write(jsonStr(fl.type));
          w.write(',');
          w.write(String.valueOf(fl.isStatic));
          w.write(',');
          w.write(jsonStr(fl.fullDoc));
          w.write(']');
        }
        w.write("],\"ms\":[");
        for (int i = 0; i < c.methods.size(); i++) {
          MethodRec mt = c.methods.get(i);
          if (i > 0) w.write(',');
          w.write('[');
          w.write(jsonStr(mt.name));
          w.write(',');
          w.write(jsonStr(mt.ret));
          w.write(',');
          w.write(jsonStr(mt.params));
          w.write(',');
          w.write(String.valueOf(mt.isStatic));
          w.write(',');
          w.write(jsonStr(mt.fullDoc));
          w.write(']');
        }
        w.write("]}");
      }
      w.write("}}");
    }

    System.out.println("Exported " + importsMap.size() + " importable types, " + classes.size() + " total classes.");
  }
}
