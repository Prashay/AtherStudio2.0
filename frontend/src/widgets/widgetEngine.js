// Shared engine and static analyzers for Ather Studio's IDE widgets

export const WIDGET_CATALOG = [
  { id: 1, key: 'complexity', name: 'Big-O & Variable Dry-Run', zone: 'Analyzer', desc: 'Time/space complexity estimate and loop variable trace scrubber.' },
  { id: 2, key: 'testCases', name: 'Edge-Case Test Matrix', zone: 'Analyzer', desc: 'Quick sample I/O pills to sanity-check Java methods and run main().' },
  { id: 4, key: 'callRadar', name: 'Interactive Call & File Radar', zone: 'Navigation', desc: 'Clickable callers/callees graph for the active file and method.' },
  { id: 5, key: 'calculator', name: 'Expression & Bitmask Eval', zone: 'Tools', desc: 'Safe arithmetic, hex, bitwise, and shift calculator.' },
  { id: 6, key: 'preCommit', name: 'Pre-Commit Guard', zone: 'Analyzer', desc: 'Scans open files for prints, empty catches, TODOs, and edge cases.' },
  { id: 7, key: 'ghostDiff', name: 'Inline AI Ghost Diff Lens', zone: 'AI', desc: 'Compact inline optimization diff preview with Tab Apply / Esc.' },
  { id: 8, key: 'clipboardRing', name: 'Smart Clipboard Ring', zone: 'Tools', desc: 'Multi-clipboard snippet history (Ctrl+Shift+V) with 1-click insert.' },
  { id: 11, key: 'patternForge', name: 'Java Pattern Forge', zone: 'Tools', desc: 'Contextual DSA pattern chips (Two Pointers, Freq Map, Kadane, etc.).' },
  { id: 14, key: 'arrayViz', name: 'Array & Pointer Strip', zone: 'Analyzer', desc: 'Visualizes array elements and stepping L/R index pointers.' },
  { id: 15, key: 'regexLens', name: 'Live Regex & Pattern Lens', zone: 'Tools', desc: 'Test Java regex literals against sample text in real time.' },
  { id: 16, key: 'defPeek', name: 'Borderless Definition Peek', zone: 'Navigation', desc: 'Peek cross-file definitions inline (Alt+Space) without switching tabs.' },
  { id: 22, key: 'unusedImports', name: 'Unused Import & Cleanup', zone: 'Analyzer', desc: 'Detects unused Java imports and removes them in one click.' },
  { id: 24, key: 'stacktraceLens', name: 'Stacktrace Root-Cause Highlighter', zone: 'Navigation', desc: 'Mutes JDK frames and pins throwing lines in your code.' }
]

const WIDGET_PREFS_KEY = 'ather.widget_prefs.v1'
const CLIPBOARD_KEY = 'ather.clipboard_ring.v1'

export function loadWidgetPrefs() {
  try {
    const raw = localStorage.getItem(WIDGET_PREFS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return {
      dockOpen: false,
      activeTab: 'all',
      enabled: {
        complexity: true,
        preCommit: true,
        ...parsed.enabled
      }
    }
  } catch {
    return { dockOpen: false, activeTab: 'all', enabled: { complexity: true, preCommit: true } }
  }
}

export function saveWidgetPrefs(prefs) {
  try {
    localStorage.setItem(WIDGET_PREFS_KEY, JSON.stringify(prefs))
  } catch {}
}

/** #1 Static Java/JS complexity & allocation heuristic analyzer */
export function analyzeComplexity(code = '') {
  if (!code) return { time: 'O(1)', space: 'O(1)', loops: 0, maxDepth: 0, allocations: 0, note: 'No active code' }
  const lines = code.split('\n')
  let depth = 0
  let loopDepth = 0
  let maxLoopDepth = 0
  let totalLoops = 0
  const loopStack = []
  let allocations = 0
  let hasSort = false
  let hasBinaryStep = false

  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    if (/\b(?:for|while)\s*\(/.test(line)) {
      totalLoops++
      loopDepth++
      if (loopDepth > maxLoopDepth) maxLoopDepth = loopDepth
      loopStack.push(depth)
    }
    if (/\bnew\s+(?:HashMap|HashSet|ArrayList|LinkedList|TreeMap|PriorityQueue|ArrayDeque|int\[|long\[|String\[)/.test(line)) {
      allocations++
    }
    if (/Arrays\.sort|Collections\.sort|\.sorted\(/.test(line)) hasSort = true
    if (/>>\s*1|mid\s*=|\/\s*2/.test(line)) hasBinaryStep = true
    const opens = (line.match(/\{/g) || []).length
    const closes = (line.match(/\}/g) || []).length
    depth += opens - closes
    while (loopStack.length && depth <= loopStack[loopStack.length - 1]) {
      loopStack.pop()
      loopDepth = Math.max(0, loopDepth - 1)
    }
  }

  let time = 'O(1)'
  if (maxLoopDepth >= 3) time = 'O(n³)'
  else if (maxLoopDepth === 2) time = 'O(n²)'
  else if (hasSort) time = 'O(n log n)'
  else if (maxLoopDepth === 1 && hasBinaryStep && !/\bfor\s*\([^:]+:/.test(code)) time = 'O(log n)'
  else if (maxLoopDepth === 1) time = 'O(n)'

  const space = allocations > 0 ? 'O(n)' : 'O(1)'
  const note = `${totalLoops} loop${totalLoops === 1 ? '' : 's'} · ${allocations} heap alloc${allocations === 1 ? '' : 's'}`
  return { time, space, loops: totalLoops, maxDepth: maxLoopDepth, allocations, note }
}

/** #14 Extract integer array literal from active code */
export function extractArraySample(code = '') {
  const m = /\{(\s*-?\d+(?:\s*,\s*-?\d+){2,15}\s*)\}|\[(\s*-?\d+(?:\s*,\s*-?\d+){2,15}\s*)\]/.exec(code)
  if (m) {
    const raw = (m[1] || m[2]).split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
    if (raw.length >= 3) return raw.slice(0, 8)
  }
  return [12, 35, 1, 10, 34]
}

/** #1 Build step trace over array for max & second largest dry-run */
export function buildTraceSteps(arr) {
  let max = -Infinity
  let second = -Infinity
  return arr.map((val, idx) => {
    if (val > max) {
      second = max
      max = val
    } else if (val > second && val !== max) {
      second = val
    }
    return {
      idx,
      val,
      max: max === -Infinity ? '-∞' : String(max),
      second: second === -Infinity ? '-∞' : String(second)
    }
  })
}

/** #4 Extract callers & callees inside current file */
export function extractCallRadar(code = '', path = '', caretLine = 1) {
  const lines = (code || '').split('\n')
  const decls = []
  const calls = new Set()
  const methRe = /(?:public|private|protected|static|final|\s)+[\w$<>\[\]]+\s+([\w$]+)\s*\([^;{}]*\)\s*\{/
  const ignore = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'println', 'print', 'super', 'this'])

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1
    const m = methRe.exec(raw)
    if (m && !ignore.has(m[1])) {
      decls.push({ name: m[1], line: lineNo })
    }
    const callRe = /\b([a-zA-Z_][\w$]*)\s*\(/g
    let cm
    while ((cm = callRe.exec(raw)) !== null) {
      if (!ignore.has(cm[1])) calls.add(cm[1])
    }
  })

  let active = decls[0] || { name: path ? path.split(/[/\\]/).pop() : 'File', line: 1 }
  for (const d of decls) {
    if (d.line <= caretLine) active = d
  }
  const outgoing = Array.from(calls).filter((c) => c !== active.name).slice(0, 6)
  return { active, decls, outgoing }
}

/** #5 CSP-safe arithmetic & bitwise evaluator */
export function evalSafeExpr(src) {
  const tokens = []
  const re = /\s*(0x[0-9a-fA-F]+|\d+(?:\.\d+)?|<<|>>|\*\*|[+\-*/%&|^~()])/g
  let pos = 0
  while (pos < src.length) {
    re.lastIndex = pos
    const m = re.exec(src)
    if (!m || m.index !== pos) {
      if (/^\s+$/.test(src.slice(pos))) break
      throw new Error('Unexpected token')
    }
    tokens.push(m[1])
    pos = re.lastIndex
  }
  if (!tokens.length) throw new Error('Empty expression')
  let idx = 0
  const peek = () => tokens[idx]
  const next = () => tokens[idx++]

  function parseOr() {
    let v = parseXor()
    while (peek() === '|') { next(); v = v | parseXor() }
    return v
  }
  function parseXor() {
    let v = parseAnd()
    while (peek() === '^') { next(); v = v ^ parseAnd() }
    return v
  }
  function parseAnd() {
    let v = parseShift()
    while (peek() === '&') { next(); v = v & parseShift() }
    return v
  }
  function parseShift() {
    let v = parseAdd()
    while (peek() === '<<' || peek() === '>>') {
      const op = next()
      const r = parseAdd()
      v = op === '<<' ? (v << r) : (v >> r)
    }
    return v
  }
  function parseAdd() {
    let v = parseMul()
    while (peek() === '+' || peek() === '-') {
      const op = next()
      v = op === '+' ? v + parseMul() : v - parseMul()
    }
    return v
  }
  function parseMul() {
    let v = parsePow()
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next()
      const r = parsePow()
      v = op === '*' ? v * r : op === '/' ? v / r : v % r
    }
    return v
  }
  function parsePow() {
    const v = parseUnary()
    if (peek() === '**') { next(); return Math.pow(v, parsePow()) }
    return v
  }
  function parseUnary() {
    if (peek() === '-') { next(); return -parseUnary() }
    if (peek() === '~') { next(); return ~parseUnary() }
    if (peek() === '(') {
      next()
      const v = parseOr()
      if (next() !== ')') throw new Error('Unbalanced parentheses')
      return v
    }
    const tok = next()
    if (tok === undefined) throw new Error('Unexpected end')
    return tok.startsWith('0x') || tok.startsWith('0X') ? parseInt(tok, 16) : Number(tok)
  }

  const res = parseOr()
  if (idx !== tokens.length || !Number.isFinite(res)) throw new Error('Invalid expression')
  return res
}

/** #6 Scan active/open tabs for pre-commit checks */
export function analyzePreCommit(tabs = [], current = null) {
  const issues = []
  const pool = tabs.length ? tabs : (current ? [current] : [])
  for (const tab of pool) {
    if (!tab?.path || typeof tab.content !== 'string') continue
    const name = tab.path.split(/[/\\]/).pop()
    const lines = tab.content.split('\n')
    lines.forEach((raw, idx) => {
      const lineNo = idx + 1
      if (/TODO|FIXME/.test(raw)) {
        issues.push({ path: tab.path, name, line: lineNo, severity: 'warn', message: 'Pending TODO/FIXME note' })
      }
      if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(raw)) {
        issues.push({ path: tab.path, name, line: lineNo, severity: 'warn', message: 'Empty catch block swallows errors' })
      }
      if (/Arrays\.sort\s*\(/.test(raw) && tab.content.includes('second')) {
        issues.push({ path: tab.path, name, line: lineNo, severity: 'info', message: 'Arrays.sort sorts in O(n log n); consider O(n) single pass' })
      }
    })
  }
  return issues.slice(0, 12)
}

/** #7 Heuristic Inline AI Ghost Diff suggestion for Java files */
export function suggestMethodOptimization(code = '') {
  if (!code) return null
  if (/Arrays\.sort\s*\(([\w$]+)\)/.test(code)) {
    const m = /Arrays\.sort\s*\(([\w$]+)\)\s*;/.exec(code)
    if (m) {
      return {
        title: `Replace Arrays.sort(${m[1]}) with O(n) pass`,
        before: m[0],
        after: `// Consider O(n) scan over ${m[1]} instead of sorting`
      }
    }
  }
  const concatMatch = /(\w+)\s*\+=\s*([^;\n]+);/.exec(code)
  if (concatMatch && /\b(for|while)\b/.test(code) && /["']/.test(concatMatch[2])) {
    return {
      title: 'Use StringBuilder inside loop for O(n) string building',
      before: concatMatch[0],
      after: `sb.append(${concatMatch[2].trim()});`
    }
  }
  return null
}

/** #8 Clipboard Ring persistence */
export function loadClipboardRing() {
  try {
    const raw = localStorage.getItem(CLIPBOARD_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    if (Array.isArray(parsed) && parsed.length) return parsed
  } catch {}
  return [
    'Map<Character, Integer> freq = new HashMap<>();',
    'Integer.MIN_VALUE',
    'System.out.println(Arrays.toString(arr));'
  ]
}

export function pushClipboardRing(ring, text) {
  const clean = String(text || '').trim()
  if (!clean) return ring
  const next = [clean, ...ring.filter((item) => item !== clean)].slice(0, 8)
  try { localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(next)) } catch {}
  return next
}

/** #11 Contextual Java Pattern Snippets */
export const JAVA_PATTERNS = [
  {
    id: 'two-pointers',
    label: 'Two Pointers',
    code: 'int left = 0, right = nums.length - 1;\nwhile (left < right) {\n    left++;\n    right--;\n}'
  },
  {
    id: 'freq-map',
    label: 'Frequency Map',
    code: 'Map<Character, Integer> freq = new HashMap<>();\nfor (char ch : s.toCharArray()) {\n    freq.merge(ch, 1, Integer::sum);\n}'
  },
  {
    id: 'sliding-window',
    label: 'Sliding Window',
    code: 'int left = 0;\nfor (int right = 0; right < nums.length; right++) {\n    while (left <= right && false) {\n        left++;\n    }\n}'
  },
  {
    id: 'kadane',
    label: 'Kadane Max Subarray',
    code: 'int curr = 0, best = Integer.MIN_VALUE;\nfor (int num : nums) {\n    curr = Math.max(num, curr + num);\n    best = Math.max(best, curr);\n}'
  },
  {
    id: 'binary-search',
    label: 'Binary Search',
    code: 'int lo = 0, hi = nums.length - 1;\nwhile (lo <= hi) {\n    int mid = lo + (hi - lo) / 2;\n    if (nums[mid] == target) return mid;\n    if (nums[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n}'
  }
]

/** #15 Extract regex literal near caret */
export function extractRegexNearLine(code = '', caretLine = 1) {
  const lines = (code || '').split('\n')
  const target = lines[Math.max(0, Math.min(lines.length - 1, caretLine - 1))] || ''
  const patMatch = /Pattern\.compile\s*\(\s*"([^"]+)"/.exec(target) || /\.split\s*\(\s*"([^"]+)"/.exec(target) || /\.matches\s*\(\s*"([^"]+)"/.exec(target)
  if (patMatch) return patMatch[1].replace(/\\\\/g, '\\')
  return '\\d+'
}

/** #22 Find unused explicit Java imports in a source file */
export function findUnusedJavaImports(code = '') {
  if (!code) return { unused: [], total: 0 }
  const lines = code.split('\n')
  const imports = []
  const bodyLines = []

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim()
    const m = /^import\s+(?:static\s+)?([\w.]+(?:\.\*)?)\s*;/.exec(trimmed)
    if (m) {
      const importPath = m[1]
      if (!importPath.endsWith('.*')) {
        const symbol = importPath.split('.').pop()
        imports.push({ line: idx + 1, symbol, importPath, rawLine: raw })
      }
      bodyLines.push('')
    } else if (/^package\s+[\w.]+\s*;/.test(trimmed)) {
      bodyLines.push('')
    } else {
      bodyLines.push(raw)
    }
  })

  if (!imports.length) return { unused: [], total: 0 }
  const strippedBody = bodyLines
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')

  const unused = imports.filter((imp) => {
    const esc = imp.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return !new RegExp(`\\b${esc}\\b`).test(strippedBody)
  })
  return { unused, total: imports.length }
}

export function cleanUnusedJavaImports(code = '') {
  const { unused } = findUnusedJavaImports(code)
  if (!unused.length) return code
  const dropLines = new Set(unused.map((u) => u.line))
  const out = []
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (dropLines.has(i + 1)) continue
    if (lines[i].trim() === '' && out.length > 0 && out[out.length - 1].trim() === '') continue
    out.push(lines[i])
  }
  return out.join('\n')
}

/** #24 Parse a Java stacktrace, muting JDK/framework frames and matching project files */
export function parseJavaStacktrace(traceText = '', knownPaths = []) {
  const lines = String(traceText || '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return { headline: '', appFrames: [], mutedCount: 0 }

  const frameRe = /^at\s+(?:[\w.$]+\/)?([\w.$<>]+)\(([^():]+)(?::(\d+))?\)/
  const isFrameworkMethod = (method) => (
    method.startsWith('java.') ||
    method.startsWith('javax.') ||
    method.startsWith('jdk.') ||
    method.startsWith('sun.') ||
    method.startsWith('com.sun.') ||
    method.startsWith('org.junit.') ||
    method.startsWith('org.springframework.') ||
    method.startsWith('org.apache.')
  )

  let headline = ''
  const appFrames = []
  let mutedCount = 0

  for (const line of lines) {
    const m = frameRe.exec(line)
    if (!m) {
      if (!headline && /(?:Exception|Error|Throwable|\bat\b)/.test(line) && !line.startsWith('at ')) {
        headline = line
      }
      continue
    }
    const [, method, fileName, lineStr] = m
    const lineNum = Number(lineStr) || 1
    const matchedPath = knownPaths.find((p) => p && (p.endsWith('/' + fileName) || p === fileName)) || null
    if (matchedPath || !isFrameworkMethod(method)) {
      appFrames.push({ method, fileName, line: lineNum, matchedPath, raw: line })
    } else {
      mutedCount++
    }
  }

  return {
    headline: headline || lines[0] || '',
    appFrames,
    mutedCount
  }
}
