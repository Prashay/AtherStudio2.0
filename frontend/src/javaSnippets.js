import { maskJavaNonCode } from './javaImports.js'
import { javaOutline } from './javaOutline.js'

export function javaSnippet(source, line, column) {
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const text = lines[line - 1] || ''
  const match = /^([\t ]*)(main\(\)|sysout)(?:;)?[\t \r]*$/.exec(text)
  if (!match) return null
  const [, indent, trigger] = match
  const end = indent.length + trigger.length + (text[indent.length + trigger.length] === ';' ? 1 : 0)
  if (column < indent.length + trigger.length || column > end) return null

  const lineStart = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0)
  const prefix = code.slice(0, lineStart)
  const open = prefix.lastIndexOf('{')
  if (open < 0) return null

  let depth = 0
  for (const token of prefix.matchAll(/[{}]/g)) depth += token[0] === '{' ? 1 : -1
  const isMain = trigger === 'main()'
  if (isMain ? depth !== 1 : depth < 2) return null

  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const bodyIndent = indent + (indent.includes('\t') ? '\t' : '  ')
  const head = 'public static void main(String[] args) {'
  const replacement = isMain ? head + newline + bodyIndent + newline + indent + '}' : 'System.out.println();'
  const start = lineStart + indent.length
  const caret = start + (isMain ? head.length + newline.length + bodyIndent.length : 'System.out.println('.length)
  return {
    offset: indent.length,
    label: isMain ? 'Create main method' : 'Print to console',
    preview: isMain ? 'public static void main(String[] args)' : 'System.out.println();',
    source: source.slice(0, start) + replacement + source.slice(lineStart + end),
    caret,
  }
}

const javaKeywords = new Set(('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record yield true false null').split(' '))

// Suggests methods already declared in the file while typing a call, e.g. `find` → `finddup(String str)`.
export function javaMethodCompletion(path, source, line, column) {
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const text = lines[line - 1] || ''
  const word = /[\w$]+$/.exec(text.slice(0, column))
  if (!word || /^[\w$(]/.test(text.slice(column))) return null
  const prefix = word[0]
  if (/^\d/.test(prefix) || javaKeywords.has(prefix)) return null
  const before = text.slice(0, word.index)
  if (/\.\s*$/.test(before) && !/\bthis\s*\.\s*$/.test(before)) return null
  // Skip declarations such as `int count` or `static void find`
  if (/[\w$>\]]\s+$/.test(before) && !/\b(?:return|else|new|throw|case)\s+$/.test(before)) return null

  const outline = javaOutline(path, source)
  const enclosing = outline.find((item) => item.kind === 'method' && line > item.startLine && line <= item.endLine)
  if (!enclosing) return null
  const lower = prefix.toLowerCase()
  const seen = new Set()
  const candidates = outline.filter((item) => item.kind === 'method' && item.name !== 'main' &&
    item.name !== prefix && item.name.toLowerCase().startsWith(lower) && !seen.has(item.label) && seen.add(item.label))
  if (!candidates.length) return null
  const method = candidates.sort((a, b) => (b.name.startsWith(prefix) - a.name.startsWith(prefix)) || a.name.length - b.name.length)[0]

  const lineStart = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0)
  const start = lineStart + word.index
  const hasParams = !/\(\s*\)/.test(method.detail.split(':')[0])
  const insert = method.name + '()'
  return {
    offset: word.index,
    label: 'Method',
    preview: method.label,
    source: source.slice(0, start) + insert + source.slice(lineStart + column),
    caret: start + method.name.length + (hasParams ? 1 : 2),
  }
}
