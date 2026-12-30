import { getJavaImportForType, javaImportSuggestions, maskJavaNonCode } from './javaImports.js'
import { extractFileImports, getJdkDocUrl, getJdkQuickDocEntry } from './jdkIndex.js'

const docsRoot = 'https://docs.oracle.com/en/java/javase/17/docs/api/java.base/'

export function getJavaHint(source, line, column, diagnostics = []) {
  const code = maskJavaNonCode(source)
  const lines = code.split('\n')
  const text = lines[line - 1] || ''
  const token = [...text.matchAll(/[\w$]+/g)].find((match) => column >= match.index && column <= match.index + match[0].length)
  const diagnostic = diagnostics.find((item) => item.column - 1 >= (token?.index ?? column) &&
    item.column - 1 <= (token ? token.index + token[0].length : column))
  const lineImports = javaImportSuggestions(source, line)
  if (!token) {
    if (!diagnostic && !lineImports.length) return null
    return { diagnostic, ...(lineImports[0] ? { importName: lineImports[0] } : {}) }
  }

  const [name] = token
  const before = text.slice(0, token.index)
  const unqualified = !/\.\s*$/.test(before)
  const imports = extractFileImports(code)
  const result = { diagnostic }

  // 1. Always prioritize unimported types on the hovered token or line
  if (unqualified) {
    const directImport = lineImports.find((q) => q.split('.').at(-1) === name)
    if (directImport) {
      result.importName = directImport
    } else if (lineImports.length && /^[A-Z]/.test(name) && getJavaImportForType(name) === lineImports[0]) {
      result.importName = lineImports[0]
    }
  } else {
    const receiverMatch = /([\w$.]+)\s*\.\s*$/.exec(before)
    const recvHead = receiverMatch?.[1]?.split('.')[0]
    const recvImport = recvHead ? lineImports.find((q) => q.split('.').at(-1) === recvHead) : null
    if (recvImport) result.importName = recvImport
  }

  // Raw HashMap quick fix
  if (name === 'HashMap' && unqualified &&
    !/\b(?:class|interface|record|enum)\s+HashMap\b/.test(code) &&
    !/\bimport\s+(?!java\.util\.HashMap\b)[\w.]+\.HashMap\s*;/.test(code)) {
    const declaration = /^\s+(\w+)\s*=\s*new\s+HashMap\s*<>\s*\(\s*\)\s*;/.exec(text.slice(token.index + name.length))
    if (declaration && /\[rawtypes\]/.test(diagnostic?.message || '')) {
      const offset = lines.slice(0, line - 1).reduce((sum, part) => sum + part.length + 1, 0) + token.index + name.length
      result.fix = { offset, text: '<Object, Object>', label: `Change type of ${declaration[1]} to HashMap<Object, Object>` }
    }
  }

  // 2. Member hover (`receiver.member` or `System.out.println`)
  const receiverChain = /([\w$.]+)\s*\.\s*$/.exec(before)?.[1]
  if (receiverChain) {
    const cleanChain = receiverChain.replace(/\s+/g, '')
    let ownerType = cleanChain
    if (cleanChain === 'System.out' || cleanChain === 'System.err') {
      ownerType = 'java.io.PrintStream'
    } else if (!/^[A-Z]/.test(cleanChain) && !cleanChain.includes('.')) {
      const prefix = lines.slice(0, line - 1).join('\n') + '\n' + before
      const declarations = [...prefix.matchAll(/\b([\w.]+)(?:\s*<[^;={}]*>)?(?:\s*\[\s*\])*\s+([\w$]+)\s*(?:=\s*new\s+([\w.]+)|(?=[=;,)\[:]))/g)]
      const last = declarations.findLast((entry) => entry[2] === cleanChain)
      if (last) {
        ownerType = last[1] === 'var' && last[3] ? last[3] : last[1]
      }
    }
    if (ownerType === 'HashMap' || ownerType === 'Map') {
      // Preserve clean Map/HashMap links + full JDK lookup
    }
    const entry = getJdkQuickDocEntry(ownerType, name, { imports })
    if (entry && (entry.title !== ownerType || ownerType === cleanChain || cleanChain === 'System.out' || cleanChain === 'System.err' || entry.signature !== `class ${entry.location}.${ownerType}`)) {
      result.signature = entry.signature
      result.description = entry.javadoc
      result.url = entry.url || `${docsRoot}${ownerType.replace(/\./g, '/')}.html`
      result.docQuery = entry.docQuery
    }
  } else if (unqualified) {
    // 3. Class / type hover
    const entry = getJdkQuickDocEntry(name, null, { imports })
    if (entry) {
      result.signature = entry.signature
      result.description = entry.javadoc
      result.url = entry.url || `${docsRoot}${name}.html`
      result.docQuery = entry.docQuery
      if (!result.importName && lineImports.includes(entry.docQuery?.name)) {
        result.importName = entry.docQuery.name
      }
    }
  }

  return result.diagnostic || result.signature || result.importName || result.fix ? result : null
}
