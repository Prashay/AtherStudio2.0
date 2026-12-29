import { maskJavaNonCode } from './javaImports.js'

const JAVA_IDENT_RE = /^[\p{L}_$][\p{L}\p{N}_$]*$/u
const JAVA_KEYWORD_RE = /^(?:abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|module|native|new|package|permits|private|protected|public|record|return|sealed|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|var|void|volatile|while|yield|true|false|null|_)$/

export function isValidJavaIdentifier(name) {
  return Boolean(name && JAVA_IDENT_RE.test(name) && !JAVA_KEYWORD_RE.test(name))
}

export function detectPublicJavaTypeName(source) {
  if (!source) return null
  const code = maskJavaNonCode(source)
  const publicTypes = []
  let depth = 0
  const tokenRe = /[{}]|(?:public\s+(?:(?:final|abstract|sealed|non-sealed|static)\s+)*(?:class|interface|enum|record)\s+([\p{L}_$][\p{L}\p{N}_$]*))/gu
  let match
  while ((match = tokenRe.exec(code)) !== null) {
    if (match[0] === '{') depth++
    else if (match[0] === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0 && match[1]) {
      publicTypes.push(match[1])
    }
  }
  if (publicTypes.length !== 1) return null
  return isValidJavaIdentifier(publicTypes[0]) ? publicTypes[0] : null
}

export function renameJavaTypeInSource(source, fromName, toName) {
  if (!source || !fromName || !toName || fromName === toName) return source
  const code = maskJavaNonCode(source)
  const occurrences = [...code.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)]
    .filter((token) => token[0] === fromName && !code.slice(0, token.index).trimEnd().endsWith('.'))
  if (!occurrences.length) return source
  let renamed = ''
  let offset = 0
  for (const token of occurrences) {
    renamed += source.slice(offset, token.index) + toName
    offset = token.index + fromName.length
  }
  return renamed + source.slice(offset)
}

export function javaClassNameFix(path, source, line, diagnostic) {
  if (!diagnostic || !/should be declared in a file named /.test(diagnostic.message)) return null
  const filename = path.split(/[\\/]/).at(-1)
  if (!filename?.endsWith('.java')) return null
  const name = filename.slice(0, -5)
  if (!isValidJavaIdentifier(name)) return null
  const code = maskJavaNonCode(source)
  const declaration = /\b(?:class|interface|enum|record)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu
  const types = [...code.matchAll(declaration)]
  const current = types.find((type) => code.slice(0, type.index).split('\n').length === line &&
    diagnostic.message.includes(type[1] + '.java'))
  if (!current || types.some((type) => type[1] === name)) return null
  const previousName = current[1]
  const nameOffset = current.index + current[0].lastIndexOf(previousName)
  const occurrences = [...code.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)]
    .filter((token) => token[0] === previousName && !code.slice(0, token.index).trimEnd().endsWith('.'))
  let renamed = ''
  let offset = 0
  for (const token of occurrences) {
    renamed += source.slice(offset, token.index) + name
    offset = token.index + previousName.length
  }
  return {
    offset: nameOffset - (code.lastIndexOf('\n', nameOffset - 1) + 1),
    previousName,
    label: 'Rename class to ' + name,
    preview: previousName + ' → ' + name,
    source: renamed + source.slice(offset),
    caret: nameOffset + occurrences.filter((token) => token.index < nameOffset).length * (name.length - previousName.length) + name.length,
    message: diagnostic.message,
  }
}
