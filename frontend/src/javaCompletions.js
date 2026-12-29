import { insertJavaImport, maskJavaNonCode } from './javaImports.js'
import { javaOutline } from './javaOutline.js'

const JAVA_KEYWORDS = new Set((
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends ' +
  'final finally float for goto if implements import instanceof int interface long native new package private ' +
  'protected public return short static strictfp super switch synchronized this throw throws transient try void ' +
  'volatile while var record yield true false null'
).split(' '))

const NON_TYPE_PREFIXES = new Set([
  'return', 'throw', 'new', 'else', 'case', 'yield', 'instanceof', 'do', 'assert',
  'package', 'import', 'class', 'interface', 'enum', 'record', 'if', 'for', 'while',
  'switch', 'try', 'catch', 'finally', 'break', 'continue', 'throws'
])

const MODIFIER_RE = /^(?:(?:public|protected|private|static|final|transient|volatile|synchronized|native|abstract|strictfp)\s+)+/

// Split top-level comma-separated segments while ignoring nested <...>, (...), [...], {...}.
function splitTopLevel(text, delimiter = ',') {
  const parts = []
  let depthParen = 0
  let depthBracket = 0
  let depthAngle = 0
  let depthBrace = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depthParen++
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1)
    else if (ch === '[') depthBracket++
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1)
    else if (ch === '{') depthBrace++
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1)
    else if (ch === '<' && text[i - 1] !== '<' && text[i + 1] !== '=') depthAngle++
    else if (ch === '>' && depthAngle > 0) depthAngle--
    else if (ch === delimiter && depthParen === 0 && depthBracket === 0 && depthAngle === 0 && depthBrace === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function stripAnnotations(text) {
  return text.replace(/@[\w$.]+(?:\s*\([^)]*\))?\s*/g, '').trim()
}

function normalizeTypeDisplay(raw) {
  return raw.replace(/\s+/g, ' ').replace(/\s*\[\s*\]/g, '[]').trim()
}

// Parse a single parameter or single-variable declaration like "final int [] arr" or "List<String> items"
function parseTypedDeclarators(rawDecl) {
  const cleaned = stripAnnotations(rawDecl).replace(MODIFIER_RE, '').trim()
  if (!cleaned) return []

  // Separate type from comma-separated declarators.
  // Walk past the type token(s): qualified identifier, optional <...>, and optional [] pairs.
  let i = 0
  const len = cleaned.length
  while (i < len && /[\w$.]/.test(cleaned[i])) i++
  if (i === 0) return []
  const baseType = cleaned.slice(0, i)
  if (NON_TYPE_PREFIXES.has(baseType)) return []

  // Generic args <...>
  while (i < len && /\s/.test(cleaned[i])) i++
  if (cleaned[i] === '<') {
    let angle = 0
    while (i < len) {
      if (cleaned[i] === '<') angle++
      else if (cleaned[i] === '>') {
        angle--
        if (angle === 0) { i++; break }
      }
      i++
    }
  }

  // Array suffixes attached to the type: int [] arr or String... args
  while (true) {
    let j = i
    while (j < len && /\s/.test(cleaned[j])) j++
    if (cleaned[j] === '[' && cleaned.slice(j).match(/^\[\s*\]/)) {
      const m = /^\[\s*\]/.exec(cleaned.slice(j))
      i = j + m[0].length
      continue
    }
    if (cleaned.slice(j, j + 3) === '...') {
      i = j + 3
      continue
    }
    break
  }

  const typeStr = normalizeTypeDisplay(cleaned.slice(0, i).replace(/\.\.\.$/, '[]'))
  const rest = cleaned.slice(i).trim()
  if (!rest) return []

  const results = []
  for (const part of splitTopLevel(rest, ',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const lhs = splitTopLevel(trimmed, '=')[0].trim()
    const rhs = trimmed.includes('=') ? trimmed.slice(trimmed.indexOf('=') + 1).trim() : ''
    const nameMatch = /^([A-Za-z_$][\w$]*)\s*((?:\[\s*\]\s*)*)$/.exec(lhs)
    if (!nameMatch) continue
    const name = nameMatch[1]
    if (JAVA_KEYWORDS.has(name)) continue
    let finalType = typeStr + (nameMatch[2] ? nameMatch[2].replace(/\s+/g, '') : '')
    if (finalType === 'var' && rhs) {
      const newMatch = /^new\s+([\w$.<>]+(?:\s*\[[^\]]*\])+|\w+(?:<[^>]*>)?)/.exec(rhs)
      if (newMatch) {
        finalType = normalizeTypeDisplay(newMatch[1].replace(/\[[^\]]*\]/g, '[]'))
      }
    }
    results.push({ name, type: finalType })
  }
  return results
}

function collectOpenScopes(code, caretOffset) {
  const openBraces = []
  for (let i = 0; i < caretOffset; i++) {
    const ch = code[i]
    if (ch === '{') openBraces.push(i)
    else if (ch === '}' && openBraces.length > 0) openBraces.pop()
  }
  return openBraces
}

function findEnclosingBraceAt(code, offset) {
  let depth = 0
  const stack = []
  for (let i = 0; i < offset; i++) {
    const ch = code[i]
    if (ch === '{') stack.push(i)
    else if (ch === '}' && stack.length > 0) stack.pop()
    depth = stack.length
  }
  return { braceOffset: stack.at(-1) ?? -1, depth }
}

function isDeclarationNameContext(before) {
  if (/^\s*(?:package|import)\b/.test(before)) return true
  if (/\b(?:class|interface|enum|record)\s+$/.test(before)) return true
  // e.g. "int [] " or "String[] " -> user is typing the new variable name
  if (/\]\s+$/.test(before) && !/\b(?:return|new|throw|case|else|yield)\s+[\w$.\[\]]+\s+$/.test(before)) {
    return true
  }
  // e.g. "int " or "List<String> " -> user is typing a new variable/method name
  if (/[\w$>]\s+$/.test(before)) {
    const prevWord = /([\w$]+)\s+$/.exec(before)?.[1]
    if (prevWord && NON_TYPE_PREFIXES.has(prevWord)) return false
    return true
  }
  return false
}

function isArrayIndexContext(code, offset) {
  let depthBracket = 0
  let depthParen = 0
  for (let i = offset - 1; i >= Math.max(0, offset - 200); i--) {
    const ch = code[i]
    if (ch === ']') depthBracket++
    else if (ch === '[') {
      if (depthBracket === 0 && depthParen === 0) return true
      depthBracket--
    } else if (ch === ')') depthParen++
    else if (ch === '(') depthParen--
    else if (ch === ';' || ch === '{' || ch === '}') break
  }
  return false
}

function isNumericType(type = '') {
  return /^(?:int|short|byte|char|Integer|Short|Byte|Character|var)$/.test(type)
}

const m = (name, type = 'void', params = '', caretOffsetDelta = null) => ({
  name,
  insertText: `${name}()`,
  displayText: `${name}(${params})`,
  type,
  kind: 'method',
  badge: 'm',
  caretOffsetDelta: caretOffsetDelta ?? (name.length + (params ? 1 : 2)),
  detail: `${name}(${params}): ${type}`
})

const f = (name, type) => ({
  name,
  insertText: name,
  displayText: name,
  type,
  kind: 'member',
  badge: 'f',
  detail: `${name}: ${type}`
})

const STRING_MEMBERS = [
  m('length', 'int'),
  m('charAt', 'char', 'int index'),
  m('substring', 'String', 'int beginIndex'),
  m('equals', 'boolean', 'Object obj'),
  m('equalsIgnoreCase', 'boolean', 'String anotherString'),
  m('compareTo', 'int', 'String anotherString'),
  m('isEmpty', 'boolean'),
  m('isBlank', 'boolean'),
  m('contains', 'boolean', 'CharSequence s'),
  m('indexOf', 'int', 'String str'),
  m('lastIndexOf', 'int', 'String str'),
  m('startsWith', 'boolean', 'String prefix'),
  m('endsWith', 'boolean', 'String suffix'),
  m('replace', 'String', 'char oldChar, char newChar'),
  m('replaceAll', 'String', 'String regex, String replacement'),
  m('split', 'String[]', 'String regex'),
  m('trim', 'String'),
  m('strip', 'String'),
  m('toCharArray', 'char[]'),
  m('toLowerCase', 'String'),
  m('toUpperCase', 'String')
]

const TYPE_MEMBERS = {
  String: STRING_MEMBERS,
  StringBuilder: [
    m('append', 'StringBuilder', 'Object obj'),
    m('toString', 'String'),
    m('length', 'int'),
    m('charAt', 'char', 'int index'),
    m('setCharAt', 'void', 'int index, char ch'),
    m('deleteCharAt', 'StringBuilder', 'int index'),
    m('delete', 'StringBuilder', 'int start, int end'),
    m('insert', 'StringBuilder', 'int offset, Object obj'),
    m('reverse', 'StringBuilder'),
    m('substring', 'String', 'int start')
  ],
  StringBuffer: [
    m('append', 'StringBuffer', 'Object obj'),
    m('toString', 'String'),
    m('length', 'int'),
    m('reverse', 'StringBuffer')
  ],
  List: [
    m('add', 'boolean', 'E e'),
    m('get', 'E', 'int index'),
    m('set', 'E', 'int index, E element'),
    m('remove', 'E', 'int index'),
    m('size', 'int'),
    m('isEmpty', 'boolean'),
    m('contains', 'boolean', 'Object o'),
    m('indexOf', 'int', 'Object o'),
    m('clear', 'void'),
    m('addAll', 'boolean', 'Collection<? extends E> c'),
    m('toArray', 'Object[]'),
    m('subList', 'List<E>', 'int fromIndex, int toIndex'),
    m('sort', 'void', 'Comparator<? super E> c'),
    m('stream', 'Stream<E>')
  ],
  Set: [
    m('add', 'boolean', 'E e'),
    m('remove', 'boolean', 'Object o'),
    m('contains', 'boolean', 'Object o'),
    m('size', 'int'),
    m('isEmpty', 'boolean'),
    m('clear', 'void'),
    m('addAll', 'boolean', 'Collection<? extends E> c'),
    m('stream', 'Stream<E>')
  ],
  Map: [
    m('put', 'V', 'K key, V value'),
    m('get', 'V', 'Object key'),
    m('getOrDefault', 'V', 'Object key, V defaultValue'),
    m('containsKey', 'boolean', 'Object key'),
    m('containsValue', 'boolean', 'Object value'),
    m('remove', 'V', 'Object key'),
    m('keySet', 'Set<K>'),
    m('values', 'Collection<V>'),
    m('entrySet', 'Set<Map.Entry<K, V>>'),
    m('size', 'int'),
    m('isEmpty', 'boolean'),
    m('clear', 'void'),
    m('putIfAbsent', 'V', 'K key, V value'),
    m('computeIfAbsent', 'V', 'K key, Function<? super K, ? extends V> fn'),
    m('forEach', 'void', 'BiConsumer<? super K, ? super V> action')
  ],
  Queue: [
    m('offer', 'boolean', 'E e'),
    m('poll', 'E'),
    m('peek', 'E'),
    m('add', 'boolean', 'E e'),
    m('remove', 'E'),
    m('size', 'int'),
    m('isEmpty', 'boolean')
  ],
  Deque: [
    m('offer', 'boolean', 'E e'),
    m('poll', 'E'),
    m('peek', 'E'),
    m('push', 'void', 'E e'),
    m('pop', 'E'),
    m('offerFirst', 'boolean', 'E e'),
    m('offerLast', 'boolean', 'E e'),
    m('pollFirst', 'E'),
    m('pollLast', 'E'),
    m('peekFirst', 'E'),
    m('peekLast', 'E'),
    m('size', 'int'),
    m('isEmpty', 'boolean')
  ],
  Stack: [
    m('push', 'E', 'E item'),
    m('pop', 'E'),
    m('peek', 'E'),
    m('empty', 'boolean'),
    m('search', 'int', 'Object o'),
    m('size', 'int'),
    m('isEmpty', 'boolean')
  ],
  Scanner: [
    m('nextInt', 'int'),
    m('nextLong', 'long'),
    m('nextDouble', 'double'),
    m('next', 'String'),
    m('nextLine', 'String'),
    m('hasNext', 'boolean'),
    m('hasNextInt', 'boolean'),
    m('hasNextLine', 'boolean'),
    m('close', 'void')
  ],
  Optional: [
    m('isPresent', 'boolean'),
    m('isEmpty', 'boolean'),
    m('get', 'T'),
    m('orElse', 'T', 'T other'),
    m('orElseGet', 'T', 'Supplier<? extends T> supplier'),
    m('orElseThrow', 'T'),
    m('ifPresent', 'void', 'Consumer<? super T> action'),
    m('map', 'Optional<U>', 'Function<? super T, ? extends U> mapper')
  ],
  Stream: [
    m('filter', 'Stream<T>', 'Predicate<? super T> predicate'),
    m('map', 'Stream<R>', 'Function<? super T, ? extends R> mapper'),
    m('flatMap', 'Stream<R>', 'Function<? super T, ? extends Stream<? extends R>> mapper'),
    m('forEach', 'void', 'Consumer<? super T> action'),
    m('collect', 'R', 'Collector<? super T, A, R> collector'),
    m('toList', 'List<T>'),
    m('count', 'long'),
    m('anyMatch', 'boolean', 'Predicate<? super T> predicate'),
    m('allMatch', 'boolean', 'Predicate<? super T> predicate'),
    m('sorted', 'Stream<T>'),
    m('distinct', 'Stream<T>'),
    m('limit', 'Stream<T>', 'long maxSize')
  ]
}
TYPE_MEMBERS.ArrayList = TYPE_MEMBERS.List
TYPE_MEMBERS.LinkedList = TYPE_MEMBERS.List
TYPE_MEMBERS.HashSet = TYPE_MEMBERS.Set
TYPE_MEMBERS.LinkedHashSet = TYPE_MEMBERS.Set
TYPE_MEMBERS.TreeSet = TYPE_MEMBERS.Set
TYPE_MEMBERS.HashMap = TYPE_MEMBERS.Map
TYPE_MEMBERS.LinkedHashMap = TYPE_MEMBERS.Map
TYPE_MEMBERS.TreeMap = TYPE_MEMBERS.Map
TYPE_MEMBERS.ArrayDeque = TYPE_MEMBERS.Deque
TYPE_MEMBERS.PriorityQueue = TYPE_MEMBERS.Queue

const STATIC_CHAIN_MEMBERS = {
  'System': [
    f('out', 'PrintStream'),
    f('err', 'PrintStream'),
    f('in', 'InputStream'),
    m('exit', 'void', 'int status'),
    m('currentTimeMillis', 'long'),
    m('nanoTime', 'long'),
    m('arraycopy', 'void', 'Object src, int srcPos, Object dest, int destPos, int length'),
    m('getenv', 'String', 'String name'),
    m('getProperty', 'String', 'String key')
  ],
  'System.out': [
    m('println', 'void', 'Object x'),
    m('print', 'void', 'Object x'),
    m('printf', 'PrintStream', 'String format, Object... args')
  ],
  'System.err': [
    m('println', 'void', 'Object x'),
    m('print', 'void', 'Object x'),
    m('printf', 'PrintStream', 'String format, Object... args')
  ],
  'Arrays': [
    m('sort', 'void', 'T[] a'),
    m('toString', 'String', 'Object[] a'),
    m('deepToString', 'String', 'Object[] a'),
    m('asList', 'List<T>', 'T... a'),
    m('copyOf', 'T[]', 'T[] original, int newLength'),
    m('copyOfRange', 'T[]', 'T[] original, int from, int to'),
    m('fill', 'void', 'T[] a, T val'),
    m('binarySearch', 'int', 'T[] a, T key'),
    m('equals', 'boolean', 'Object[] a, Object[] b'),
    m('stream', 'Stream<T>', 'T[] array')
  ],
  'Math': [
    m('max', 'int', 'int a, int b'),
    m('min', 'int', 'int a, int b'),
    m('abs', 'int', 'int a'),
    m('sqrt', 'double', 'double a'),
    m('pow', 'double', 'double a, double b'),
    m('floor', 'double', 'double a'),
    m('ceil', 'double', 'double a'),
    m('round', 'long', 'double a'),
    m('random', 'double'),
    f('PI', 'double'),
    f('E', 'double')
  ],
  'Collections': [
    m('sort', 'void', 'List<T> list'),
    m('reverse', 'void', 'List<?> list'),
    m('shuffle', 'void', 'List<?> list'),
    m('max', 'T', 'Collection<? extends T> coll'),
    m('min', 'T', 'Collection<? extends T> coll'),
    m('frequency', 'int', 'Collection<?> c, Object o'),
    m('swap', 'void', 'List<?> list, int i, int j'),
    m('emptyList', 'List<T>'),
    m('emptySet', 'Set<T>'),
    m('emptyMap', 'Map<K, V>')
  ],
  'Objects': [
    m('equals', 'boolean', 'Object a, Object b'),
    m('hash', 'int', 'Object... values'),
    m('requireNonNull', 'T', 'T obj'),
    m('isNull', 'boolean', 'Object obj'),
    m('nonNull', 'boolean', 'Object obj'),
    m('toString', 'String', 'Object o')
  ],
  'Character': [
    m('isLetter', 'boolean', 'char ch'),
    m('isDigit', 'boolean', 'char ch'),
    m('isLetterOrDigit', 'boolean', 'char ch'),
    m('isWhitespace', 'boolean', 'char ch'),
    m('toLowerCase', 'char', 'char ch'),
    m('toUpperCase', 'char', 'char ch'),
    m('getNumericValue', 'int', 'char ch')
  ],
  'Integer': [
    m('parseInt', 'int', 'String s'),
    m('valueOf', 'Integer', 'String s'),
    m('toString', 'String', 'int i'),
    m('compare', 'int', 'int x, int y'),
    m('bitCount', 'int', 'int i'),
    f('MAX_VALUE', 'int'),
    f('MIN_VALUE', 'int')
  ],
  'Long': [
    m('parseLong', 'long', 'String s'),
    m('valueOf', 'Long', 'String s'),
    f('MAX_VALUE', 'long'),
    f('MIN_VALUE', 'long')
  ],
  'Double': [
    m('parseDouble', 'double', 'String s'),
    m('valueOf', 'Double', 'String s'),
    f('MAX_VALUE', 'double'),
    f('MIN_VALUE', 'double')
  ],
  'String': [
    m('valueOf', 'String', 'Object obj'),
    m('format', 'String', 'String format, Object... args'),
    m('join', 'String', 'CharSequence delimiter, CharSequence... elements')
  ],
  'Collectors': [
    m('toList', 'Collector<T, ?, List<T>>'),
    m('toSet', 'Collector<T, ?, Set<T>>'),
    m('joining', 'Collector<CharSequence, ?, String>'),
    m('groupingBy', 'Collector<T, ?, Map<K, List<T>>>', 'Function<? super T, ? extends K> classifier'),
    m('counting', 'Collector<T, ?, Long>')
  ]
}

const STANDARD_TYPES = [
  ['String', 'java.lang', null],
  ['StringBuilder', 'java.lang', null],
  ['System', 'java.lang', null],
  ['Math', 'java.lang', null],
  ['Integer', 'java.lang', null],
  ['Long', 'java.lang', null],
  ['Double', 'java.lang', null],
  ['Float', 'java.lang', null],
  ['Character', 'java.lang', null],
  ['Boolean', 'java.lang', null],
  ['Object', 'java.lang', null],
  ['Exception', 'java.lang', null],
  ['RuntimeException', 'java.lang', null],
  ['List', 'java.util', 'java.util.List'],
  ['ArrayList', 'java.util', 'java.util.ArrayList'],
  ['LinkedList', 'java.util', 'java.util.LinkedList'],
  ['Map', 'java.util', 'java.util.Map'],
  ['HashMap', 'java.util', 'java.util.HashMap'],
  ['LinkedHashMap', 'java.util', 'java.util.LinkedHashMap'],
  ['TreeMap', 'java.util', 'java.util.TreeMap'],
  ['Set', 'java.util', 'java.util.Set'],
  ['HashSet', 'java.util', 'java.util.HashSet'],
  ['LinkedHashSet', 'java.util', 'java.util.LinkedHashSet'],
  ['TreeSet', 'java.util', 'java.util.TreeSet'],
  ['Queue', 'java.util', 'java.util.Queue'],
  ['Deque', 'java.util', 'java.util.Deque'],
  ['ArrayDeque', 'java.util', 'java.util.ArrayDeque'],
  ['Stack', 'java.util', 'java.util.Stack'],
  ['PriorityQueue', 'java.util', 'java.util.PriorityQueue'],
  ['Arrays', 'java.util', 'java.util.Arrays'],
  ['Collections', 'java.util', 'java.util.Collections'],
  ['Objects', 'java.util', 'java.util.Objects'],
  ['Optional', 'java.util', 'java.util.Optional'],
  ['Scanner', 'java.util', 'java.util.Scanner'],
  ['Stream', 'java.util.stream', 'java.util.stream.Stream'],
  ['Collectors', 'java.util.stream', 'java.util.stream.Collectors'],
  ['IOException', 'java.io', 'java.io.IOException']
].map(([name, pkg, importQualified]) => ({
  name,
  insertText: name,
  displayText: name,
  type: pkg,
  kind: 'type',
  badge: 'C',
  importQualified,
  detail: importQualified || `${pkg}.${name}`
}))

const EXPRESSION_KEYWORDS = (
  'new true false null this super instanceof'
).split(' ').map((kw) => ({
  name: kw,
  insertText: kw,
  displayText: kw,
  type: 'keyword',
  kind: 'keyword',
  badge: 'k',
  detail: kw
}))

const METHOD_BODY_KEYWORDS = (
  'return if else for while do switch case default break continue try catch finally throw ' +
  'int long double float boolean char byte short var void'
).split(' ').map((kw) => ({
  name: kw,
  insertText: kw,
  displayText: kw,
  type: 'keyword',
  kind: 'keyword',
  badge: 'k',
  detail: kw
}))

const CLASS_BODY_KEYWORDS = (
  'public private protected static final abstract synchronized void int long double float boolean char byte short class interface enum record'
).split(' ').map((kw) => ({
  name: kw,
  insertText: kw,
  displayText: kw,
  type: 'keyword',
  kind: 'keyword',
  badge: 'k',
  detail: kw
}))

function hasImportOrSamePackage(code, qualified) {
  if (!qualified) return true
  const pkg = qualified.slice(0, qualified.lastIndexOf('.'))
  const samePkg = code.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1]
  if (samePkg === pkg) return true
  const simple = qualified.split('.').at(-1)
  const imports = [...code.matchAll(/^\s*import\s+(?:static\s+)?([\w.$]+(?:\.\*)?)\s*;/gm)].map((x) => x[1])
  return imports.some((imp) => imp === qualified || imp === `${pkg}.*` || imp.endsWith(`.${simple}`))
}

function buildLiveTemplates(scopeDepth, source, line) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const rawLine = source.split('\n')[line - 1] ?? ''
  const lineIndent = /^[\t ]*/.exec(rawLine)?.[0] || ''
  const unitIndent = detectUnitIndent(source)
  const bodyIndent = lineIndent + unitIndent
  if (scopeDepth === 1) {
    const psvm = `public static void main(String[] args) {${newline}${bodyIndent}${newline}${lineIndent}}`
    return [{
      name: 'psvm',
      insertText: psvm,
      displayText: 'psvm (main method)',
      type: 'template',
      kind: 'template',
      badge: 'T',
      liveTemplate: true,
      caretOffsetDelta: `public static void main(String[] args) {${newline}${bodyIndent}`.length,
      detail: 'public static void main(String[] args)'
    }]
  }
  if (scopeDepth >= 2) {
    const fori = `for (int i = 0; i < ; i++) {${newline}${bodyIndent}${newline}${lineIndent}}`
    return [
      {
        name: 'sout',
        insertText: 'System.out.println();',
        displayText: 'sout (System.out.println)',
        type: 'template',
        kind: 'template',
        badge: 'T',
        liveTemplate: true,
        caretOffsetDelta: 'System.out.println('.length,
        detail: 'System.out.println()'
      },
      {
        name: 'serr',
        insertText: 'System.err.println();',
        displayText: 'serr (System.err.println)',
        type: 'template',
        kind: 'template',
        badge: 'T',
        liveTemplate: true,
        caretOffsetDelta: 'System.err.println('.length,
        detail: 'System.err.println()'
      },
      {
        name: 'fori',
        insertText: fori,
        displayText: 'fori (indexed for loop)',
        type: 'template',
        kind: 'template',
        badge: 'T',
        liveTemplate: true,
        caretOffsetDelta: 'for (int i = 0; i < '.length,
        detail: 'for (int i = 0; i < ; i++)'
      }
    ]
  }
  return []
}

function extractScopedSymbols(path, source, code, line, caretOffset) {
  const openScopes = collectOpenScopes(code, caretOffset)
  const openScopeSet = new Set(openScopes)
  const outline = javaOutline(path, source)
  const enclosingMethod = outline.find((item) => item.kind === 'method' && line >= item.startLine && line <= item.endLine)
  const isStaticMethod = enclosingMethod
    ? /\bstatic\b/.test(code.slice(Math.max(0, enclosingMethod.offset - 40), enclosingMethod.offset + 80))
    : false

  const symbols = []
  const seenNames = new Set()

  // 1. Local variable declarations (before caret, inside still-open scopes)
  // Match statement chunks inside open scopes
  const stmtRegex = /(?:^|[;{}])\s*([^;{}]+)/g
  let stmtMatch
  while ((stmtMatch = stmtRegex.exec(code)) !== null) {
    const stmtOffset = stmtMatch.index + (stmtMatch[0].length - stmtMatch[1].length)
    if (stmtOffset >= caretOffset) break
    const stmt = stmtMatch[1].trim()
    if (!stmt) continue
    const stmtEndOffset = stmtOffset + stmtMatch[1].trimEnd().length

    const { braceOffset, depth } = findEnclosingBraceAt(code, stmtOffset)
    if (depth < 2) continue // Class-level handled below
    if (braceOffset >= 0 && !openScopeSet.has(braceOffset)) continue

    // Handle `for (int i = 0` or `for (int x : arr)` or `if (...)` / `while (...)` / `try (...)` / `catch (...)`
    let declSource = stmt
    const isHeaderStmt = /^(?:for|try|catch)\s*\(/.test(stmt)
    if (!isHeaderStmt && stmtEndOffset >= caretOffset) continue
    if (isHeaderStmt) {
      const parenStart = stmt.indexOf('(')
      // Find matching ')' or take until '{'
      let pDepth = 0
      let parenEnd = stmt.length
      for (let i = parenStart; i < stmt.length; i++) {
        if (stmt[i] === '(') pDepth++
        else if (stmt[i] === ')') {
          pDepth--
          if (pDepth === 0) { parenEnd = i; break }
        }
      }
      const headerInner = stmt.slice(parenStart + 1, parenEnd).trim()
      // Only include for/try/catch header vars if the caret is inside that header or inside its body block
      const afterHeader = code.slice(stmtOffset + parenEnd)
      const bodyBraceMatch = /^\)\s*\{/.exec(afterHeader)
      const bodyBraceOffset = bodyBraceMatch ? stmtOffset + parenEnd + bodyBraceMatch[0].length - 1 : -1
      const insideHeader = caretOffset >= stmtOffset + parenStart && caretOffset <= stmtOffset + parenEnd + 1
      const insideBody = bodyBraceOffset >= 0 && openScopeSet.has(bodyBraceOffset)
      if (!insideHeader && !insideBody) continue

      if (/^for\s*\(/.test(stmt) && headerInner.includes(':')) {
        if (!insideBody) continue
        declSource = splitTopLevel(headerInner, ':')[0].trim()
      } else if (/^catch\s*\(/.test(stmt)) {
        if (!insideBody) continue
        const multiCatch = headerInner.split('|').at(-1).trim()
        declSource = multiCatch
      } else {
        declSource = headerInner
      }
    } else if (/^(?:if|while|switch|synchronized)\s*\(/.test(stmt)) {
      continue
    }

    // Ignore lines with trailing method call signature `foo(...)` without `=`
    if (/^[\w$.<>[\] ]+\s+[\w$]+\s*\([^)]*\)\s*$/.test(declSource)) continue

    for (const decl of parseTypedDeclarators(declSource)) {
      symbols.push({
        name: decl.name,
        insertText: decl.name,
        type: decl.type,
        kind: 'local',
        badge: 'v',
        offset: stmtOffset,
        detail: `${decl.type} ${decl.name}`
      })
    }
  }

  // 2. Method / constructor parameters for open method/constructor scopes
  const methodHeaderRegex = /(?:^|[;{}])\s*((?:(?:public|protected|private|static|final|abstract|synchronized|default|native|strictfp|@[\w$]+(?:\([^)]*\))?)\s+)*(?:<[\w$,\s?]+>\s+)?(?:[\w$.<>?,\[\] ]+?\s+)?[\w$]+\s*\(([^;{}()]*)\)\s*(?:throws\s+[^;{}]+)?)\s*\{/g
  let mh
  while ((mh = methodHeaderRegex.exec(code)) !== null) {
    const braceIdx = mh.index + mh[0].length - 1
    if (!openScopeSet.has(braceIdx)) continue
    const paramsStr = (mh[2] || '').trim()
    if (!paramsStr) continue
    for (const paramChunk of splitTopLevel(paramsStr, ',')) {
      for (const decl of parseTypedDeclarators(paramChunk)) {
        symbols.push({
          name: decl.name,
          insertText: decl.name,
          type: decl.type,
          kind: 'param',
          badge: 'p',
          offset: mh.index,
          detail: `${decl.type} ${decl.name}`
        })
      }
    }
  }

  // 3. Class-level fields (at brace depth === 1 inside class)
  const fieldRegex = /(?:^|[;{}])\s*([^;{}]+)/g
  let fm
  while ((fm = fieldRegex.exec(code)) !== null) {
    const stmtOffset = fm.index + (fm[0].length - fm[1].length)
    const stmt = fm[1].trim()
    if (!stmt) continue
    const { depth } = findEnclosingBraceAt(code, stmtOffset)
    if (depth !== 1) continue
    if (/\b(?:class|interface|enum|record)\b/.test(stmt)) continue
    if (/^[\w$.<>[\] @(),]+\s+[\w$]+\s*\([^)]*\)/.test(stmt) && !stmt.includes('=')) continue
    const fieldIsStatic = /\bstatic\b/.test(stmt)
    for (const decl of parseTypedDeclarators(stmt)) {
      symbols.push({
        name: decl.name,
        insertText: decl.name,
        type: decl.type,
        kind: 'field',
        badge: 'f',
        isStatic: fieldIsStatic,
        offset: stmtOffset,
        detail: `${decl.type} ${decl.name}`
      })
    }
  }

  // Deduplicate keeping nearest local/param/field in priority order (locals closest to caret win)
  const locals = symbols.filter((s) => s.kind === 'local').sort((a, b) => b.offset - a.offset)
  const params = symbols.filter((s) => s.kind === 'param')
  const fields = symbols.filter((s) => s.kind === 'field')

  const ordered = []
  for (const item of [...locals, ...params, ...fields]) {
    if (seenNames.has(item.name)) continue
    seenNames.add(item.name)
    ordered.push(item)
  }

  // 4. Methods from outline
  const methodItems = []
  const seenMethods = new Set()
  for (const item of outline) {
    if (item.kind !== 'method' || item.name === 'main') continue
    if (seenMethods.has(item.label)) continue
    seenMethods.add(item.label)
    const hasParams = !/\(\s*\)/.test((item.detail || '').split(':')[0])
    const returnType = (item.detail || '').split(':').slice(1).join(':').trim() || 'void'
    methodItems.push({
      name: item.name,
      insertText: `${item.name}()`,
      type: returnType,
      kind: 'method',
      badge: 'm',
      offset: item.offset,
      caretOffsetDelta: item.name.length + (hasParams ? 1 : 2),
      detail: item.label
    })
  }

  return { variables: ordered, methods: methodItems, isStaticMethod }
}

function detectUnitIndent(source) {
  for (const row of source.split(/\r?\n/)) {
    const m = /^(\t| +)\S/.exec(row)
    if (m) return m[1][0] === '\t' ? '\t' : (m[1].length >= 4 ? '    ' : '  ')
  }
  return '  '
}

function inferLiteralArg(rawArg, index, usedNames) {
  const arg = rawArg.trim()
  let type = 'Object'
  let baseName = `arg${index + 1}`
  if (/^"(?:\\.|[^"\\])*"$/.test(arg)) {
    type = 'String'
    baseName = 'str'
  } else if (/^'(?:\\.|[^'\\])*'$/.test(arg)) {
    type = 'char'
    baseName = 'ch'
  } else if (/^(?:true|false)$/.test(arg)) {
    type = 'boolean'
    baseName = 'flag'
  } else if (/^-?\d+[lL]$/.test(arg)) {
    type = 'long'
    baseName = 'n'
  } else if (/^-?\d+$/.test(arg)) {
    type = 'int'
    baseName = 'n'
  } else if (/^-?(?:\d+\.\d*|\.\d+)[fF]$/.test(arg)) {
    type = 'float'
    baseName = 'val'
  } else if (/^-?(?:\d+\.\d*|\.\d+)[dD]?$/.test(arg)) {
    type = 'double'
    baseName = 'val'
  } else if (/^new\s+([\w$.<>]+)\s*(?:\[[^\]]*\])+$/.test(arg)) {
    const m = /^new\s+([\w$.<>]+)\s*((?:\[[^\]]*\])+)/.exec(arg)
    type = `${m[1]}${m[2].replace(/\[[^\]]*\]/g, '[]')}`
    baseName = 'arr'
  } else if (/^new\s+([\w$.<>]+)\s*\(/.test(arg)) {
    type = /^new\s+([\w$.<>]+)\s*\(/.exec(arg)[1]
    const simple = type.split('.').at(-1).replace(/<.*$/, '')
    baseName = simple.charAt(0).toLowerCase() + simple.slice(1) || baseName
  }
  let name = baseName
  let suffix = 2
  while (usedNames.has(name)) name = `${baseName}${suffix++}`
  usedNames.add(name)
  return `${type} ${name}`
}

function inferReturnTypeFromCallSite(code, callIndex) {
  const lineStart = code.lastIndexOf('\n', callIndex - 1) + 1
  const lineEnd = code.indexOf('\n', callIndex)
  const lineText = code.slice(lineStart, lineEnd < 0 ? code.length : lineEnd).trim()
  const declMatch = /^(?:(?:final|var)\s+)?([\w$.<>[\]]+)\s+[\w$]+\s*=/.exec(lineText)
  if (declMatch && declMatch[1] !== 'var') return declMatch[1]
  if (/^(?:if|while)\s*\(/.test(lineText)) return 'boolean'
  return 'Object'
}

function extractUndeclaredMethodCalls(path, source, code, outline) {
  const declared = new Set(outline.filter((item) => item.kind === 'method').map((item) => item.name))
  const calls = new Map()
  const lines = code.split('\n')
  const callRegex = /\b([A-Za-z_$][\w$]*)\s*\(/g
  let m
  while ((m = callRegex.exec(code)) !== null) {
    const name = m[1]
    if (JAVA_KEYWORDS.has(name) || declared.has(name) || calls.has(name)) continue
    const prefix = code.slice(Math.max(0, m.index - 24), m.index)
    if (/(?:\bnew\s+|\.\s*)$/.test(prefix) && !/\bthis\s*\.\s*$/.test(prefix)) continue
    const { depth } = findEnclosingBraceAt(code, m.index)
    if (depth < 2) continue

    // Extract balanced argument list
    const openParen = m.index + m[0].length - 1
    let pDepth = 1
    let i = openParen + 1
    while (i < code.length && pDepth > 0) {
      if (code[i] === '(') pDepth++
      else if (code[i] === ')') pDepth--
      i++
    }
    if (pDepth !== 0) continue
    const argsRaw = code.slice(openParen + 1, i - 1).trim()
    const callLine = code.slice(0, m.index).split('\n').length
    const { variables } = extractScopedSymbols(path, source, code, callLine, m.index)
    const usedNames = new Set()
    const params = []
    if (argsRaw) {
      const rawArgs = splitTopLevel(argsRaw, ',')
      rawArgs.forEach((rawArg, idx) => {
        const argTrimmed = rawArg.trim()
        const rawSourceArg = source.slice(openParen + 1, i - 1)
        const origArg = splitTopLevel(rawSourceArg, ',')[idx]?.trim() || argTrimmed
        if (/^[A-Za-z_$][\w$]*$/.test(argTrimmed)) {
          const found = variables.find((v) => v.name === argTrimmed)
          if (found) {
            let paramName = found.name
            let n = 2
            while (usedNames.has(paramName)) paramName = `${found.name}${n++}`
            usedNames.add(paramName)
            params.push(`${found.type} ${paramName}`)
            return
          }
        }
        params.push(inferLiteralArg(origArg, idx, usedNames))
      })
    }
    calls.set(name, {
      name,
      paramsStr: params.join(', '),
      inferredReturnType: inferReturnTypeFromCallSite(code, m.index),
      offset: m.index
    })
  }
  return [...calls.values()]
}

function getClassLevelMethodStubCompletions(path, source, code, line, column, text, beforeWord, afterCaret, prefix, wordStart, lineStart, explicit) {
  if (/^\s*(?:package|import)\b/.test(text)) return null
  if (/[=(;{}]/.test(beforeWord)) return null
  if (/\b(?:class|interface|enum|record)\s+[\w$]*$/.test(beforeWord)) return null
  const { depth } = findEnclosingBraceAt(code, lineStart + wordStart)
  if (depth !== 1) return null

  const outline = javaOutline(path, source)
  const calls = extractUndeclaredMethodCalls(path, source, code, outline)
  if (!calls.length) return null

  const lower = prefix.toLowerCase()
  const matched = calls
    .filter((call) => !prefix || call.name.toLowerCase().includes(lower))
    .sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(lower) ? 0 : 1
      const bStarts = b.name.toLowerCase().startsWith(lower) ? 0 : 1
      return aStarts - bStarts || a.name.length - b.name.length || a.name.localeCompare(b.name)
    })
  if (!matched.length) return null
  if (!explicit && prefix) {
    const exact = matched.find((item) => item.name === prefix)
    const hasLonger = matched.some((item) => item.name !== prefix && item.name.toLowerCase().startsWith(lower))
    if (exact && !hasLonger) return null
  }

  const withoutMods = beforeWord.trim().replace(MODIFIER_RE, '').trim()
  const hasReturnType = Boolean(withoutMods)
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const rawLine = source.split('\n')[line - 1] ?? ''
  const lineIndent = /^[\t ]*/.exec(rawLine)?.[0] || ''
  const bodyIndent = lineIndent + detectUnitIndent(source)
  const hasTrailingParen = /^\s*\(/.test(afterCaret)
  const replaceStart = lineStart + wordStart
  const replaceEnd = lineStart + column

  return {
    offset: wordStart,
    replaceStart,
    replaceEnd,
    prefix,
    explicit,
    items: matched.slice(0, 8).map((call) => {
      const signaturePrefix = hasReturnType ? '' : `${call.inferredReturnType} `
      const insertText = hasTrailingParen
        ? `${signaturePrefix}${call.name}`
        : `${signaturePrefix}${call.name}(${call.paramsStr}) {${newline}${bodyIndent}${newline}${lineIndent}}`
      const caretOffsetDelta = hasTrailingParen
        ? insertText.length
        : `${signaturePrefix}${call.name}(${call.paramsStr}) {${newline}${bodyIndent}`.length
      return {
        name: call.name,
        insertText,
        displayText: `${signaturePrefix}${call.name}(${call.paramsStr})`,
        type: hasReturnType ? withoutMods : call.inferredReturnType,
        kind: 'method',
        badge: 'm',
        detail: `${hasReturnType ? withoutMods : call.inferredReturnType} ${call.name}(${call.paramsStr})`,
        source: source.slice(0, replaceStart) + insertText + source.slice(replaceEnd),
        caret: replaceStart + caretOffsetDelta
      }
    })
  }
}

function resolveProjectClass(code, typeName, projectClasses = []) {
  if (!typeName || !projectClasses.length) return null
  const clean = typeName.replace(/<.*$/, '').trim()
  const imported = [...code.matchAll(/^\s*import\s+([\w.]+)\s*;/gm)].map((x) => x[1])
  const samePkg = code.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1] || ''
  if (clean.includes('.')) {
    return projectClasses.find((c) => c.qualifiedName === clean) || null
  }
  const exactImport = imported.find((imp) => imp.endsWith('.' + clean))
  if (exactImport) {
    const found = projectClasses.find((c) => c.qualifiedName === exactImport)
    if (found) return found
  }
  return projectClasses.find((c) => c.package === samePkg && c.name === clean)
    || projectClasses.find((c) => c.name === clean)
    || null
}

function projectClassToMembers(cls, staticOnly = false) {
  if (!cls) return []
  const items = []
  for (const field of cls.fields || []) {
    if (staticOnly && !field.isStatic) continue
    if (!staticOnly && field.isStatic) continue
    items.push(f(field.name, field.type))
  }
  for (const meth of cls.methods || []) {
    if (staticOnly && !meth.isStatic) continue
    if (!staticOnly && meth.isStatic) continue
    items.push(m(meth.name, meth.returnType, meth.params || ''))
  }
  return items
}

export function getJavaCompletions(path, source, line, column, { explicit = false, projectClasses = [] } = {}) {
  if (!path?.endsWith('.java') || !source || line < 1) return null
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const text = lines[line - 1] ?? ''
  if (/^\s*(?:package|import)\b/.test(text)) return null

  const beforeCaret = text.slice(0, column)
  const afterCaret = text.slice(column)
  // Don't pop up right in the middle of an existing identifier
  if (/^[\w$]/.test(afterCaret)) return null

  const wordMatch = /[\w$]+$/.exec(beforeCaret)
  const prefix = wordMatch ? wordMatch[0] : ''
  const wordStart = wordMatch ? wordMatch.index : column
  const beforeWord = beforeCaret.slice(0, wordStart)
  const isDotAccess = /[\w$]\s*\.\s*$/.test(beforeWord)

  if (!explicit && !prefix && !isDotAccess) return null
  if (!explicit && /^\d/.test(prefix)) return null

  const lineStart = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0)
  const methodStubResult = getClassLevelMethodStubCompletions(
    path, source, code, line, column, text, beforeWord, afterCaret, prefix, wordStart, lineStart, explicit
  )
  if (methodStubResult) return methodStubResult

  if (isDeclarationNameContext(beforeWord)) return null
  const caretOffset = lineStart + column
  const { depth: scopeDepth } = findEnclosingBraceAt(code, lineStart + wordStart)
  const { variables, methods, isStaticMethod } = extractScopedSymbols(path, source, code, line, caretOffset)

  // Check dot-access completion: e.g. `arr.`, `System.out.`, `myService.`, `this.`
  const chainMatch = /((?:[\w$]+\s*\.\s*)+)$/.exec(beforeWord)
  let pool = []
  if (chainMatch) {
    const chain = chainMatch[1].replace(/\s+/g, '').replace(/\.$/, '')
    const parts = chain.split('.')
    if (chain === 'this') {
      pool = [...variables.filter((v) => v.kind === 'field'), ...methods]
    } else if (STATIC_CHAIN_MEMBERS[chain]) {
      pool = STATIC_CHAIN_MEMBERS[chain]
    } else if (parts.length === 1) {
      const recvVar = variables.find((v) => v.name === parts[0])
      if (recvVar) {
        if (/\[\s*\]/.test(recvVar.type)) {
          pool = [f('length', 'int'), m('clone', recvVar.type)]
        } else {
          const baseType = recvVar.type.replace(/<.*$/, '').split('.').at(-1).trim()
          pool = TYPE_MEMBERS[baseType] || []
          if (!pool.length) {
            const customCls = resolveProjectClass(code, recvVar.type, projectClasses)
            if (customCls) pool = projectClassToMembers(customCls, false)
          }
        }
      } else {
        const staticCls = resolveProjectClass(code, parts[0], projectClasses)
        if (staticCls) pool = projectClassToMembers(staticCls, true)
      }
    }
    if (!pool.length) return null
  } else {
    const usableVars = variables.filter((v) => !(v.kind === 'field' && isStaticMethod && !v.isStatic))
    const isStatementStart = /(?:^|[;{}])\s*$/.test(beforeWord)
    const templates = (scopeDepth <= 1 || isStatementStart) ? buildLiveTemplates(scopeDepth, source, line) : []
    const keywords = scopeDepth <= 1
      ? CLASS_BODY_KEYWORDS
      : isStatementStart
        ? [...METHOD_BODY_KEYWORDS, ...EXPRESSION_KEYWORDS]
        : EXPRESSION_KEYWORDS
    const inNewExpr = /\bnew\s+$/.test(beforeWord)
    const stdTypes = inNewExpr
      ? STANDARD_TYPES.filter((t) => ['ArrayList', 'HashMap', 'HashSet', 'LinkedList', 'LinkedHashMap', 'TreeMap', 'TreeSet', 'ArrayDeque', 'StringBuilder', 'Scanner', 'Stack', 'PriorityQueue'].includes(t.name))
        .map((t) => {
          const ctor = t.name === 'Scanner' ? 'Scanner(System.in)' : ['ArrayList', 'HashMap', 'HashSet', 'LinkedList', 'LinkedHashMap', 'TreeMap', 'TreeSet', 'ArrayDeque', 'Stack', 'PriorityQueue'].includes(t.name) ? `${t.name}<>()` : `${t.name}()`
          return { ...t, insertText: ctor, displayText: ctor, caretOffsetDelta: t.name === 'Scanner' ? ctor.length : ctor.indexOf('(') + 1 }
        })
      : STANDARD_TYPES

    const seenTypeNames = new Set(stdTypes.map((t) => t.name))
    const customTypes = []
    for (const cls of projectClasses) {
      if (!cls?.name || seenTypeNames.has(cls.name)) continue
      seenTypeNames.add(cls.name)
      const importQualified = cls.package ? cls.qualifiedName : null
      if (inNewExpr) {
        const hasArgsCtor = (cls.constructors || []).some((c) => Boolean(c.params))
        const ctor = `${cls.name}()`
        customTypes.push({
          name: cls.name,
          insertText: ctor,
          displayText: ctor,
          type: cls.package || 'project',
          kind: 'type',
          badge: 'C',
          importQualified,
          caretOffsetDelta: cls.name.length + (hasArgsCtor ? 1 : 2),
          detail: cls.qualifiedName
        })
      } else {
        customTypes.push({
          name: cls.name,
          insertText: cls.name,
          displayText: cls.name,
          type: cls.package || 'project',
          kind: 'type',
          badge: 'C',
          importQualified,
          detail: cls.qualifiedName
        })
      }
    }
    const types = [...stdTypes, ...customTypes]
    if (scopeDepth <= 1) {
      pool = [...templates, ...types, ...keywords]
    } else {
      pool = [...usableVars, ...methods, ...templates, ...types, ...keywords]
    }
  }

  if (!pool.length) return null

  const lower = prefix.toLowerCase()
  const arrayIndexBoost = isArrayIndexContext(code, lineStart + wordStart)
  const kindRank = { local: 0, param: 1, field: 2, member: 2, method: 3, template: 4, type: 5, keyword: 6 }

  const matches = pool
    .filter((item) => {
      if (!prefix) return true
      return item.name.toLowerCase().includes(lower)
    })
    .map((item) => {
      const nameLower = item.name.toLowerCase()
      const matchTier = !prefix ? 0
        : item.name.startsWith(prefix) ? 0
        : nameLower.startsWith(lower) ? 1
        : 2
      const indexPenalty = arrayIndexBoost && !isNumericType(item.type) ? 1 : 0
      return { item, matchTier, indexPenalty }
    })
    .sort((a, b) =>
      a.matchTier - b.matchTier ||
      a.indexPenalty - b.indexPenalty ||
      (kindRank[a.item.kind] ?? 9) - (kindRank[b.item.kind] ?? 9) ||
      a.item.name.length - b.item.name.length ||
      a.item.name.localeCompare(b.item.name)
    )
    .map(({ item }) => item)
    .slice(0, 14)

  if (!matches.length) return null

  // When typing automatically (without Ctrl+Space), don't hijack Enter if user already finished typing the only exact non-template/non-method match.
  if (!explicit && prefix) {
    const exact = matches.find((item) => item.name === prefix)
    const hasLongerPrefixMatch = matches.some((item) => item.name !== prefix && item.name.toLowerCase().startsWith(lower))
    if (exact && !hasLongerPrefixMatch && !exact.liveTemplate && exact.kind !== 'method') return null
  }

  const replaceStart = lineStart + wordStart
  const replaceEnd = lineStart + column
  return {
    offset: wordStart,
    replaceStart,
    replaceEnd,
    prefix,
    explicit,
    items: matches.map((item) => {
      const insertText = item.insertText || item.name
      let nextSource = source.slice(0, replaceStart) + insertText + source.slice(replaceEnd)
      let nextCaret = replaceStart + (item.caretOffsetDelta ?? insertText.length)
      if (item.importQualified && !hasImportOrSamePackage(code, item.importQualified)) {
        const imported = insertJavaImport(nextSource, item.importQualified)
        nextSource = imported.source
        if (imported.offset <= replaceStart) nextCaret += imported.length
      }
      return {
        ...item,
        insertText,
        source: nextSource,
        caret: nextCaret
      }
    })
  }
}

export function getJavaParameterInfo(path, source, line, column, { projectClasses = [] } = {}) {
  if (!path?.endsWith('.java') || !source || line < 1) return null
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const lineStart = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0)
  const caretOffset = lineStart + column

  // Walk backwards from caretOffset to find the innermost open '('
  let depthParen = 0
  let depthBracket = 0
  let activeIndex = 0
  let openParen = -1
  for (let i = caretOffset - 1; i >= Math.max(0, caretOffset - 600); i--) {
    const ch = code[i]
    if (ch === ')') depthParen++
    else if (ch === '(') {
      if (depthParen === 0) {
        openParen = i
        break
      }
      depthParen--
    } else if (ch === ']') depthBracket++
    else if (ch === '[') depthBracket = Math.max(0, depthBracket - 1)
    else if (ch === ',' && depthParen === 0 && depthBracket === 0) activeIndex++
    else if (ch === ';' || ch === '{' || ch === '}') break
  }
  if (openParen < 0) return null

  const beforeOpen = code.slice(Math.max(0, openParen - 80), openParen)
  const callMatch = /(?:([\w$.]+)\s*\.\s*)?([A-Za-z_$][\w$]*)\s*$/.exec(beforeOpen)
  if (!callMatch) return null
  const receiverChain = callMatch[1] ? callMatch[1].replace(/\s+/g, '') : ''
  const methodName = callMatch[2]
  if (JAVA_KEYWORDS.has(methodName)) return null

  const signatures = []
  const addSig = (paramsInput, returnType = 'void') => {
    const params = Array.isArray(paramsInput)
      ? paramsInput.map((p) => String(p).trim()).filter(Boolean)
      : (String(paramsInput || '').trim() ? splitTopLevel(String(paramsInput), ',').map((p) => p.trim()) : [])
    signatures.push({ params, returnType, label: `${methodName}(${params.join(', ')})` })
  }

  if (receiverChain) {
    if (STATIC_CHAIN_MEMBERS[receiverChain]) {
      for (const item of STATIC_CHAIN_MEMBERS[receiverChain]) {
        if (item.name === methodName && item.kind === 'method') {
          const inner = item.displayText.slice(item.name.length + 1, -1)
          addSig(inner, item.type)
        }
      }
    } else {
      const { variables } = extractScopedSymbols(path, source, code, line, caretOffset)
      const recvVar = variables.find((v) => v.name === receiverChain)
      if (recvVar) {
        const baseType = recvVar.type.replace(/<.*$/, '').split('.').at(-1).trim()
        for (const item of TYPE_MEMBERS[baseType] || []) {
          if (item.name === methodName && item.kind === 'method') {
            const inner = item.displayText.slice(item.name.length + 1, -1)
            addSig(inner, item.type)
          }
        }
        const customCls = resolveProjectClass(code, recvVar.type, projectClasses)
        for (const meth of customCls?.methods || []) {
          if (meth.name === methodName) addSig(meth.params || '', meth.returnType)
        }
      } else {
        const staticCls = resolveProjectClass(code, receiverChain, projectClasses)
        for (const meth of staticCls?.methods || []) {
          if (meth.name === methodName) addSig(meth.params || '', meth.returnType)
        }
      }
    }
  } else {
    // Constructor call `new Foo(...)` or local method call `foo(...)`
    const isNew = new RegExp(`\\bnew\\s+${methodName}\\s*$`).test(beforeOpen)
    if (isNew) {
      const cls = resolveProjectClass(code, methodName, projectClasses)
      for (const ctor of cls?.constructors || []) {
        addSig(ctor.params || '', cls.name)
      }
    } else {
      const outline = javaOutline(path, source)
      for (const item of outline) {
        if (item.kind === 'method' && item.name === methodName) {
          const detail = item.detail || '()'
          const colonIdx = detail.indexOf(':')
          const paramPart = (colonIdx >= 0 ? detail.slice(0, colonIdx) : detail).replace(/^\(|\)$/g, '')
          const retPart = colonIdx >= 0 ? detail.slice(colonIdx + 1).trim() : 'void'
          addSig(paramPart, retPart)
        }
      }
      for (const cls of projectClasses) {
        if (cls.path === path) continue
        for (const meth of cls.methods || []) {
          if (meth.name === methodName) addSig(meth.params || '', meth.returnType)
        }
      }
    }
  }

  if (!signatures.length) return null
  const callStartLine = code.slice(0, openParen).split('\n').length
  const callLineStart = lines.slice(0, callStartLine - 1).reduce((offset, row) => offset + row.length + 1, 0)
  return {
    methodName,
    activeIndex,
    signatures,
    line: callStartLine,
    offset: Math.max(0, openParen - callLineStart)
  }
}

export function getJavaQuickDoc(path, source, line, column, { projectClasses = [] } = {}) {
  if (!path?.endsWith('.java') || !source || line < 1) return null
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const lineText = lines[line - 1] ?? ''
  const wordMatch = [...lineText.matchAll(/[A-Za-z_$][\w$]*/g)].find(
    (match) => column >= match.index && column <= match.index + match[0].length
  )
  if (!wordMatch) return null
  const word = wordMatch[0]
  const lineStart = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0)
  const caretOffset = lineStart + wordMatch.index
  const beforeWord = lineText.slice(0, wordMatch.index)

  // 1. Receiver member lookup (`receiver.word`)
  const chainMatch = /([\w$.]+)\s*\.\s*$/.exec(beforeWord)
  if (chainMatch) {
    const chain = chainMatch[1].replace(/\s+/g, '')
    if (STATIC_CHAIN_MEMBERS[chain]) {
      const mem = STATIC_CHAIN_MEMBERS[chain].find((x) => x.name === word)
      if (mem) {
        return {
          title: `${chain}.${word}`,
          signature: `${mem.type} ${chain}.${mem.displayText}`,
          location: 'Java Standard Library',
          javadoc: '',
          offset: wordMatch.index
        }
      }
    }
    const { variables } = extractScopedSymbols(path, source, code, line, caretOffset)
    const recv = variables.find((v) => v.name === chain)
    const targetType = recv ? recv.type : chain
    const cls = resolveProjectClass(code, targetType, projectClasses)
    if (cls) {
      const meth = cls.methods?.find((x) => x.name === word)
      if (meth) {
        return {
          title: `${cls.name}.${meth.name}`,
          signature: `${meth.returnType} ${meth.name}(${meth.params || ''})`,
          location: cls.qualifiedName,
          javadoc: meth.javadoc || '',
          offset: wordMatch.index
        }
      }
      const fld = cls.fields?.find((x) => x.name === word)
      if (fld) {
        return {
          title: `${cls.name}.${fld.name}`,
          signature: `${fld.type} ${fld.name}`,
          location: cls.qualifiedName,
          javadoc: fld.javadoc || '',
          offset: wordMatch.index
        }
      }
    }
    const baseType = targetType.replace(/<.*$/, '').split('.').at(-1).trim()
    const stdMem = (TYPE_MEMBERS[baseType] || []).find((x) => x.name === word)
    if (stdMem) {
      return {
        title: `${baseType}.${word}`,
        signature: `${stdMem.type} ${stdMem.displayText}`,
        location: 'Java Standard Library',
        javadoc: '',
        offset: wordMatch.index
      }
    }
  }

  // 2. Local variable / parameter / field in current file
  const { variables } = extractScopedSymbols(path, source, code, line, caretOffset)
  const localVar = variables.find((v) => v.name === word)
  if (localVar) {
    const declLine = code.slice(0, localVar.offset).split('\n').length
    return {
      title: localVar.name,
      signature: `${localVar.type} ${localVar.name}`,
      location: `${localVar.kind} · line ${declLine}`,
      javadoc: '',
      offset: wordMatch.index
    }
  }

  // 3. Method or class in project index (including current file)
  const projClass = resolveProjectClass(code, word, projectClasses)
  if (projClass) {
    return {
      title: projClass.name,
      signature: `${projClass.kind} ${projClass.qualifiedName}`,
      location: projClass.path,
      javadoc: projClass.javadoc || '',
      offset: wordMatch.index
    }
  }
  for (const cls of projectClasses) {
    const meth = cls.methods?.find((x) => x.name === word)
    if (meth) {
      return {
        title: meth.name,
        signature: `${meth.returnType} ${meth.name}(${meth.params || ''})`,
        location: `${cls.qualifiedName} (${cls.path}:${meth.line})`,
        javadoc: meth.javadoc || '',
        offset: wordMatch.index
      }
    }
  }

  // 4. Current file outline fallback
  const outlineItem = javaOutline(path, source).find((item) => item.name === word)
  if (outlineItem) {
    return {
      title: outlineItem.name,
      signature: outlineItem.label,
      location: `${path.split('/').at(-1)}:${outlineItem.startLine}`,
      javadoc: '',
      offset: wordMatch.index
    }
  }

  // 5. Standard JDK class doc
  const stdType = STANDARD_TYPES.find((t) => t.name === word)
  if (stdType) {
    return {
      title: stdType.name,
      signature: `class ${stdType.detail}`,
      location: stdType.type,
      javadoc: 'Java Standard Library type',
      offset: wordMatch.index
    }
  }

  return null
}
