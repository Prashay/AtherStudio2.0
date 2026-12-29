export function javaOutline(path, source) {
  if (!path?.endsWith('.java')) return []
  const mask = (match) => match.replace(/[^\r\n]/g, ' ')
  const code = source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, mask)
  const declarations = /^[ \t]*(?:@[\w$.]+(?:\s*\([^)]*\))?\s+)*(?:(?:public|protected|private|static|final|abstract|synchronized|default|native|strictfp|sealed|non-sealed)\s+)*(?:(class|interface|enum|record)\s+([\w$]+)|(?:<[\w$,\s?.&]+>\s+)?([\w$.<>?,\[\]](?:[\w$.<>?,\[\] ]*[\w$.<>?,\[\]])?)\s+([\w$]+)\s*\(([^;{}()]*)\)\s*(?:throws\s+[^;{}]+)?(?:\{|;))/gm
  return Array.from(code.matchAll(declarations), (entry) => {
    const [, type, className, returnType, method, parameters] = entry
    const cleanReturnType = returnType ? returnType.trim() : ''
    if (!type && (!cleanReturnType || /^(?:return|throw|new|else|if|while|for|switch|catch|case)\b/.test(cleanReturnType))) return null
    const offset = entry.index + entry[0].search(/\S/)
    // Skip method-call statements ending with `;` inside method bodies (depth >= 2)
    if (!type && entry[0].trimEnd().endsWith(';')) {
      let d = 0
      for (let k = 0; k < offset; k++) {
        if (code[k] === '{') d++
        else if (code[k] === '}') d = Math.max(0, d - 1)
      }
      if (d !== 1) return null
    }
    const startLine = code.slice(0, offset).split('\n').length

    // Brace matching to calculate endLine and method minimization range
    let endLine = startLine
    let endOffset = offset
    if (entry[0].trimEnd().endsWith('{')) {
      let depth = 1
      let idx = entry.index + entry[0].length
      while (idx < code.length && depth > 0) {
        if (code[idx] === '{') depth++
        else if (code[idx] === '}') {
          depth--
          if (depth === 0) {
            endOffset = idx
            break
          }
        }
        idx++
      }
      if (depth > 0) endOffset = Math.max(offset, code.length - 1)
      endLine = code.slice(0, endOffset).split('\n').length
    }

    const subKind = type || 'method'
    const badge = type === 'class' ? 'C'
      : type === 'interface' ? 'I'
      : type === 'enum' ? 'E'
      : type === 'record' ? 'R'
      : 'M'
    const color = type === 'class' ? '#f59e0b'
      : type === 'interface' ? '#a855f7'
      : type === 'enum' ? '#d97706'
      : type === 'record' ? '#fb923c'
      : '#38bdf8'

    const name = type ? className : method
    const cleanParams = parameters ? parameters.trim().replace(/\s+/g, ' ') : ''
    const detail = type ? type : `(${cleanParams})${returnType ? ': ' + returnType.trim() : ''}`

    return {
      offset,
      line: startLine,
      startLine,
      endLine,
      canFold: endLine > startLine,
      label: type ? className : `${method}(${cleanParams}): ${returnType ? returnType.trim() : 'void'}`,
      name,
      detail,
      kind: type ? 'type' : 'method',
      subKind,
      badge,
      color,
      runnable: !type && method === 'main' && /\bstatic\b/.test(entry[0])
    }
  }).filter(Boolean)
}
