import { JDK_IMPORTS } from './jdkIndex.js'

const typePackages = {
  'java.util': 'ArrayDeque ArrayList Arrays Collection Collections Comparator Deque EnumMap EnumSet HashMap HashSet Iterator LinkedHashMap LinkedHashSet LinkedList List ListIterator Map NavigableMap NavigableSet Objects Optional OptionalInt PriorityQueue Queue Random Scanner Set SortedMap SortedSet Spliterator StringJoiner TreeMap TreeSet UUID',
  'java.util.concurrent': 'Callable CompletableFuture ConcurrentHashMap CountDownLatch Executor ExecutorService Executors Future TimeUnit',
  'java.util.function': 'BiConsumer BiFunction Consumer Function Predicate Supplier UnaryOperator',
  'java.util.stream': 'Collectors IntStream Stream',
  'java.io': 'BufferedReader BufferedWriter File FileInputStream FileOutputStream IOException InputStream OutputStream PrintWriter',
  'java.math': 'BigDecimal BigInteger',
  'java.net': 'URI URL',
  'java.nio.file': 'Files Path Paths',
  'java.time': 'Duration Instant LocalDate LocalDateTime LocalTime Period ZoneId ZonedDateTime',
  'org.springframework.stereotype': 'Component Controller Indexed Repository Service',
  'org.springframework.beans.factory.annotation': 'Autowired Configurable Qualifier Value',
  'org.springframework.context.annotation': 'Bean Configuration Lazy Primary Profile PropertySource Scope',
  'org.springframework.web.bind.annotation': 'ControllerAdvice CrossOrigin DeleteMapping ExceptionHandler GetMapping ModelAttribute PatchMapping PathVariable PostMapping PutMapping RequestBody RequestHeader RequestMapping RequestMethod RequestParam RequestPart ResponseBody ResponseStatus RestController RestControllerAdvice',
  'org.springframework.boot.autoconfigure': 'EnableAutoConfiguration SpringBootApplication',
  'org.springframework.boot': 'CommandLineRunner SpringApplication',
  'org.springframework.http': 'HttpEntity HttpHeaders HttpMethod HttpStatus MediaType ResponseEntity',
  'org.springframework.transaction.annotation': 'Transactional',
  'lombok': 'AllArgsConstructor Builder Cleanup Data EqualsAndHashCode Getter NoArgsConstructor NonNull RequiredArgsConstructor Setter Singular SneakyThrows Synchronized ToString Value With',
  'lombok.extern.slf4j': 'Slf4j',
  'lombok.extern.log4j': 'Log4j2',
  'org.slf4j': 'Logger LoggerFactory',
  'jakarta.annotation': 'PostConstruct PreDestroy Resource',
  'jakarta.validation': 'Valid',
  'jakarta.validation.constraints': 'Email Max Min NotBlank NotEmpty NotNull Pattern Positive Size',
}

const commonTypos = {
  'Autowire': 'org.springframework.beans.factory.annotation.Autowired',
  'slf4j': 'lombok.extern.slf4j.Slf4j',
  'component': 'org.springframework.stereotype.Component',
  'service': 'org.springframework.stereotype.Service',
  'repository': 'org.springframework.stereotype.Repository',
  'restController': 'org.springframework.web.bind.annotation.RestController',
}

const ANNOTATION_PACKAGES = new Set([
  'org.springframework.stereotype',
  'org.springframework.beans.factory.annotation',
  'org.springframework.context.annotation',
  'org.springframework.web.bind.annotation',
  'org.springframework.boot.autoconfigure',
  'org.springframework.transaction.annotation',
  'lombok',
  'lombok.extern.slf4j',
  'lombok.extern.log4j',
  'jakarta.annotation',
  'jakarta.validation',
  'jakarta.validation.constraints'
])

const annotationImportsByType = new Map()
const importsByType = new Map(Object.entries(JDK_IMPORTS))
for (const [pkg, types] of Object.entries(typePackages)) {
  for (const type of types.split(' ')) {
    if (!type) continue
    const qualified = pkg + '.' + type
    if (ANNOTATION_PACKAGES.has(pkg)) {
      annotationImportsByType.set(type, qualified)
      if (!importsByType.has(type)) importsByType.set(type, qualified)
    } else {
      importsByType.set(type, qualified)
    }
  }
}

export function getJavaImportForType(typeName, isAnnotation = false) {
  if (isAnnotation && annotationImportsByType.has(typeName)) {
    return annotationImportsByType.get(typeName)
  }
  return importsByType.get(typeName) || null
}

export function maskJavaNonCode(source) {
  return source.replace(/\/\*[\s\S]*?(?:\*\/|(?![\s\S]))|\/\/[^\r\n]*|"""[\s\S]*?(?:"""|(?![\s\S]))|"(?:\\.|[^"\\\r\n])*(?:"|(?=\r?$))|'(?:\\.|[^'\\\r\n])*(?:'|(?=\r?$))/gm,
    (token) => token.replace(/[^\r\n]/g, ' '))
}

export function javaImportSuggestions(source, lineNumber) {
  const code = maskJavaNonCode(source)
  const line = code.split('\n')[lineNumber - 1]
  if (!line || /^\s*(?:package|import)\b/.test(line)) return []

  const existing = [...code.matchAll(/^\s*import\s+(?:static\s+)?([\w.$]+(?:\.\*)?)\s*;/gm)].map((match) => match[1])
  const declared = new Set([...code.matchAll(/\b(?:class|interface|enum|record)\s+(\w+)/g)].map((match) => match[1]))
  const samePackage = code.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1]
  const suggestions = new Set()
  for (const match of line.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const name = match[0]
    const beforeToken = line.slice(0, match.index).trimEnd()
    const isAnnotation = beforeToken.endsWith('@')
    const qualified = isAnnotation
      ? (annotationImportsByType.get(name) || commonTypos[name] || importsByType.get(name))
      : importsByType.get(name)
    if (!qualified || beforeToken.endsWith('.') || declared.has(name)) continue
    const typePackage = qualified.slice(0, qualified.lastIndexOf('.'))
    if (samePackage === typePackage || existing.some((item) => item.endsWith('.' + name) || item === typePackage + '.*')) continue
    suggestions.add(qualified)
  }
  return [...suggestions]
}

export function insertJavaImport(source, qualified) {
  const code = maskJavaNonCode(source)
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const statement = 'import ' + qualified + ';'
  const imports = [...code.matchAll(/^\s*import\s+(?!static\b)[\w.$*]+\s*;/gm)]
  const packageMatch = code.match(/^\s*package\s+[\w.]+\s*;/m)
  const anchor = imports.at(-1) || packageMatch
  let offset, text
  if (anchor) {
    offset = anchor.index + anchor[0].length
    // Keep a trailing comment with the declaration it describes.
    let lineEnd = source.indexOf('\n', offset)
    const trailing = source.slice(offset, lineEnd === -1 ? undefined : lineEnd)
    if (/^\s*\/\*/.test(trailing) && !trailing.includes('*/')) {
      const close = source.indexOf('*/', offset)
      if (close >= 0) lineEnd = source.indexOf('\n', close + 2)
    }
    if (lineEnd >= 0 && !code.slice(offset, lineEnd).trim()) {
      offset = lineEnd + 1
      text = (imports.length ? '' : newline) + statement + newline
      if (!imports.length && !/^\s*[\r\n]/.test(source.slice(offset))) text += newline
    } else {
      text = newline.repeat(imports.length ? 1 : 2) + statement + newline
    }
  } else {
    offset = code.search(/[^\s\uFEFF]/)
    if (offset < 0) offset = source.length
    const header = source.slice(0, offset)
    const declarationDoc = header.match(/\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*$/)
    if (declarationDoc) offset = declarationDoc.index
    text = statement + newline + newline
  }
  return { source: source.slice(0, offset) + text + source.slice(offset), offset, length: text.length }
}

export function insertAllJavaImports(source) {
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const missing = new Set()
  const seenSimpleNames = new Set()

  for (let i = 1; i <= lines.length; i++) {
    for (const qualified of javaImportSuggestions(source, i)) {
      const lastDot = qualified.lastIndexOf('.')
      const typePackage = lastDot >= 0 ? qualified.slice(0, lastDot) : ''
      const simpleName = lastDot >= 0 ? qualified.slice(lastDot + 1) : qualified
      if (typePackage === 'java.lang' || seenSimpleNames.has(simpleName)) continue
      seenSimpleNames.add(simpleName)
      missing.add(qualified)
    }
  }

  const added = [...missing].sort()
  if (added.length === 0) return { source, added: [] }

  let next = source
  for (const qualified of added) {
    next = insertJavaImport(next, qualified).source
  }
  return { source: next, added }
}
