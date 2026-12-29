import { insertJavaImport, maskJavaNonCode } from './javaImports.js'
import { javaOutline } from './javaOutline.js'
import { cleanUnusedJavaImports } from './widgets/widgetEngine.js'

const JAVA_PRIMITIVES = new Set(['boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short'])

const JAVA_KEYWORDS = new Set((
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends ' +
  'final finally float for goto if implements import instanceof int interface long native new package private ' +
  'protected public return short static strictfp super switch synchronized this throw throws transient try void ' +
  'volatile while var record yield true false null'
).split(' '))

function detectUnitIndent(source) {
  for (const row of source.split(/\r?\n/)) {
    const m = /^(\t| +)\S/.exec(row)
    if (m) return m[1][0] === '\t' ? '\t' : (m[1].length >= 4 ? '    ' : '  ')
  }
  return '  '
}

function getNewline(source) {
  return source.includes('\r\n') ? '\r\n' : '\n'
}

function offsetToLine(text, offset) {
  return text.slice(0, Math.max(0, offset)).split('\n').length
}

function lineStartOffset(text, line) {
  const lines = text.split('\n')
  let off = 0
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) off += lines[i].length + 1
  return off
}

function capitalize(name) {
  if (!name) return ''
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function inferExpressionType(expr, scopeTypes = new Map()) {
  const s = (expr || '').trim()
  if (!s) return 'var'
  if (/^"(?:\\.|[^"\\])*"$/.test(s)) return 'String'
  if (/^'(?:\\.|[^'\\])*'$/.test(s)) return 'char'
  if (/^(?:true|false)$/.test(s) || /(?:==|!=|<=|>=|&&|\|\||!)/.test(s)) return 'boolean'
  if (/^-?\d+[lL]$/.test(s)) return 'long'
  if (/^-?\d+$/.test(s)) return 'int'
  if (/^-?(?:\d+\.\d*|\.\d+)[fF]$/.test(s)) return 'float'
  if (/^-?(?:\d+\.\d*|\.\d+)[dD]?$/.test(s)) return 'double'
  const newArr = /^new\s+([\w$.<>]+)((?:\s*\[[^\]]*\])+)/.exec(s)
  if (newArr) return `${newArr[1]}${newArr[2].replace(/\[[^\]]*\]/g, '[]').replace(/\s+/g, '')}`
  const newObj = /^new\s+([\w$.<>]+)\s*\(/.exec(s)
  if (newObj) return newObj[1].replace(/<.*>$/, '<>')
  if (/^[A-Za-z_$][\w$]*$/.test(s) && scopeTypes.has(s)) return scopeTypes.get(s)
  if (/\.length\s*(?:\(\s*\))?$/.test(s) || /\.size\s*\(\s*\)$/.test(s)) return 'int'
  if (/\.toString\s*\(\s*\)$/.test(s) || /\+.*"(?:\\.|[^"\\])*"|"(?:\\.|[^"\\])*".*\+/.test(s)) return 'String'
  if (/[+\-*/%]/.test(s)) return 'int'
  return 'var'
}

function inferConstantType(expr) {
  const t = inferExpressionType(expr)
  return t === 'var' ? 'Object' : t.replace(/<>$/, '')
}

export function inspectEnclosingJavaClass(source, line = 1) {
  if (!source) return null
  const code = maskJavaNonCode(source)
  const classRe = /\b(?:(public|protected|private)\s+)?(?:(?:abstract|final|static|sealed|non-sealed)\s+)*(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)(?:\s*<[^>]*>)?(?:\s*\([^)]*\))?(?:\s+extends\s+([\w$.<>]+))?(?:\s+implements\s+([\w$.<> ,]+))?\s*\{/g
  const classes = []
  let cm
  while ((cm = classRe.exec(code)) !== null) {
    const openBrace = cm.index + cm[0].length - 1
    let depth = 1
    let closeBrace = openBrace + 1
    while (closeBrace < code.length && depth > 0) {
      if (code[closeBrace] === '{') depth++
      else if (code[closeBrace] === '}') depth--
      closeBrace++
    }
    const bodyStart = openBrace + 1
    const bodyEnd = depth === 0 ? closeBrace - 1 : code.length
    const startLine = offsetToLine(code, cm.index)
    const endLine = offsetToLine(code, bodyEnd)
    classes.push({
      name: cm[3],
      kind: cm[2],
      superClass: cm[4] ? cm[4].replace(/<.*$/, '').trim() : '',
      interfaces: cm[5] ? cm[5].split(',').map((s) => s.replace(/<.*$/, '').trim()).filter(Boolean) : [],
      startLine,
      endLine,
      openBrace,
      bodyStart,
      bodyEnd,
      headerOffset: cm.index
    })
  }
  if (!classes.length) return null
  const target = classes.filter((c) => line >= c.startLine && line <= c.endLine).at(-1) || classes[0]

  const fields = []
  const existingMethods = new Set()
  let memberDepth = 0
  let stmtStart = target.bodyStart
  let firstMemberOffset = target.bodyStart

  for (let i = target.bodyStart; i < target.bodyEnd; i++) {
    const ch = code[i]
    if (ch === '{') {
      if (memberDepth === 0) {
        const header = code.slice(stmtStart, i).trim()
        const methMatch = /([A-Za-z_$][\w$]*)\s*\(([^()]*)\)/.exec(header)
        if (methMatch) existingMethods.add(`${methMatch[1]}(${methMatch[2].replace(/\s+/g, ' ').trim()})`)
        stmtStart = i + 1
      }
      memberDepth++
    } else if (ch === '}') {
      memberDepth = Math.max(0, memberDepth - 1)
      if (memberDepth === 0) stmtStart = i + 1
    } else if (ch === ';' && memberDepth === 0) {
      const stmt = code.slice(stmtStart, i).trim()
      if (stmt && !/\b(?:class|interface|enum|record)\b/.test(stmt) && !/\([^)]*\)\s*$/.test(stmt)) {
        const cleaned = stmt
          .replace(/@[\w$.]+(?:\([^)]*\))?\s*/g, '')
          .replace(/^(?:(?:public|protected|private|static|final|transient|volatile)\s+)+/, '')
          .trim()
        const fm = /^([\w$.<>]+(?:\s*\[\s*\])*)\s+(.+)$/.exec(cleaned)
        const baseType = fm ? fm[1].replace(/(?:\s*\[.*|<.*)$/, '').trim() : ''
        if (fm && (!JAVA_KEYWORDS.has(baseType) || JAVA_PRIMITIVES.has(baseType))) {
          const type = fm[1].replace(/\s*\[\s*\]/g, '[]').replace(/\s+/g, ' ')
          const isStatic = /\bstatic\b/.test(stmt)
          const isFinal = /\bfinal\b/.test(stmt)
          for (const part of fm[2].split(',')) {
            const nm = /^([A-Za-z_$][\w$]*)/.exec(part.split('=')[0].trim())
            if (nm && !JAVA_KEYWORDS.has(nm[1])) {
              fields.push({ name: nm[1], type, isStatic, isFinal })
              firstMemberOffset = i + 1
            }
          }
        }
      }
      stmtStart = i + 1
    }
  }

  const classLineStart = code.lastIndexOf('\n', target.headerOffset - 1) + 1
  const classIndent = /^[\t ]*/.exec(source.slice(classLineStart, target.headerOffset))?.[0] || ''
  const unitIndent = detectUnitIndent(source)
  const memberIndent = classIndent + unitIndent

  return {
    ...target,
    fields,
    existingMethods,
    firstMemberOffset,
    classIndent,
    memberIndent,
    unitIndent
  }
}

function resolveMemberInsertOffset(source, classInfo, insertLine) {
  const code = maskJavaNonCode(source)
  if (insertLine && insertLine > classInfo.startLine && insertLine <= classInfo.endLine) {
    // Only insert directly at cursor if at member depth 0 inside the class
    const pos = lineStartOffset(source, insertLine)
    let depth = 0
    for (let i = classInfo.bodyStart; i < Math.min(pos, classInfo.bodyEnd); i++) {
      if (code[i] === '{') depth++
      else if (code[i] === '}') depth = Math.max(0, depth - 1)
    }
    if (depth === 0) return pos
  }
  return classInfo.bodyEnd
}

function insertMemberBlock(source, classInfo, blockText, insertLine) {
  const newline = getNewline(source)
  const offset = resolveMemberInsertOffset(source, classInfo, insertLine)
  const before = source.slice(0, offset)
  const after = source.slice(offset)
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n')
  const padBefore = (needsLeadingNewline ? newline : '') + (before.trimEnd().endsWith('{') ? '' : newline)
  const padAfter = after.startsWith('\n') || after.startsWith('\r\n') ? '' : newline
  const inserted = `${padBefore}${blockText}${padAfter}`
  return {
    source: before + inserted + after,
    caret: before.length + padBefore.length + blockText.length
  }
}

export function generateConstructor(source, classInfo, selectedFieldNames = [], insertLine = null) {
  if (!classInfo) return null
  const nl = getNewline(source)
  const ind = classInfo.memberIndent
  const bodyInd = ind + classInfo.unitIndent
  const selected = classInfo.fields.filter((f) => selectedFieldNames.includes(f.name))
  const params = selected.map((f) => `${f.type} ${f.name}`).join(', ')
  const assignments = selected.map((f) => `${bodyInd}this.${f.name} = ${f.name};`).join(nl)
  const body = assignments ? `${nl}${assignments}${nl}${ind}` : `${nl}${bodyInd}${nl}${ind}`
  const block = `${ind}public ${classInfo.name}(${params}) {${body}}`
  return insertMemberBlock(source, classInfo, block, insertLine)
}

export function generateGettersSetters(source, classInfo, selectedFieldNames = [], mode = 'both', insertLine = null) {
  if (!classInfo) return null
  const nl = getNewline(source)
  const ind = classInfo.memberIndent
  const bodyInd = ind + classInfo.unitIndent
  const selected = classInfo.fields.filter((f) => selectedFieldNames.includes(f.name))
  if (!selected.length) return null

  const blocks = []
  for (const field of selected) {
    const cap = capitalize(field.name)
    if (mode === 'getter' || mode === 'both') {
      const prefix = /^(?:boolean|Boolean)$/.test(field.type) ? 'is' : 'get'
      blocks.push(
        `${ind}public ${field.type} ${prefix}${cap}() {${nl}${bodyInd}return ${field.name};${nl}${ind}}`
      )
    }
    if ((mode === 'setter' || mode === 'both') && !field.isFinal) {
      blocks.push(
        `${ind}public void set${cap}(${field.type} ${field.name}) {${nl}${bodyInd}this.${field.name} = ${field.name};${nl}${ind}}`
      )
    }
  }
  if (!blocks.length) return null
  return insertMemberBlock(source, classInfo, blocks.join(`${nl}${nl}`), insertLine)
}

export function generateToString(source, classInfo, selectedFieldNames = [], insertLine = null) {
  if (!classInfo) return null
  const nl = getNewline(source)
  const ind = classInfo.memberIndent
  const bodyInd = ind + classInfo.unitIndent
  const selected = classInfo.fields.filter((f) => selectedFieldNames.includes(f.name))
  let returnExpr = `"${classInfo.name}{}"`
  if (selected.length) {
    const parts = selected.map((f, idx) => {
      const prefix = idx === 0 ? `${f.name}=` : `, ${f.name}=`
      return f.type === 'String'
        ? `"${prefix}'" + ${f.name} + '\\''`
        : `"${prefix}" + ${f.name}`
    })
    returnExpr = `"${classInfo.name}{" + ${parts.join(' + ')} + "}"`
  }
  const block = [
    `${ind}@Override`,
    `${ind}public String toString() {`,
    `${bodyInd}return ${returnExpr};`,
    `${ind}}`
  ].join(nl)
  return insertMemberBlock(source, classInfo, block, insertLine)
}

export function generateEqualsHashCode(source, classInfo, selectedFieldNames = [], insertLine = null) {
  if (!classInfo) return null
  const nl = getNewline(source)
  const ind = classInfo.memberIndent
  const bodyInd = ind + classInfo.unitIndent
  const selected = classInfo.fields.filter((f) => selectedFieldNames.includes(f.name))
  const comparisons = selected.length
    ? selected.map((f) => (
      /^(?:int|long|short|byte|char|boolean|float|double)$/.test(f.type)
        ? `${f.name} == that.${f.name}`
        : `Objects.equals(${f.name}, that.${f.name})`
    )).join(' && ')
    : 'true'
  const hashArgs = selected.map((f) => f.name).join(', ')
  const block = [
    `${ind}@Override`,
    `${ind}public boolean equals(Object o) {`,
    `${bodyInd}if (this == o) return true;`,
    `${bodyInd}if (o == null || getClass() != o.getClass()) return false;`,
    `${bodyInd}${classInfo.name} that = (${classInfo.name}) o;`,
    `${bodyInd}return ${comparisons};`,
    `${ind}}`,
    '',
    `${ind}@Override`,
    `${ind}public int hashCode() {`,
    `${bodyInd}return Objects.hash(${hashArgs});`,
    `${ind}}`
  ].join(nl)

  const res = insertMemberBlock(source, classInfo, block, insertLine)
  if (!/^\s*import\s+(?:java\.util\.Objects|java\.util\.\*)\s*;/m.test(maskJavaNonCode(res.source))) {
    const imported = insertJavaImport(res.source, 'java.util.Objects')
    return {
      source: imported.source,
      caret: res.caret + (imported.offset <= res.caret ? imported.length : 0)
    }
  }
  return res
}

export function listOverridableMethods(classInfo, projectClasses = []) {
  if (!classInfo) return []
  const candidates = []
  const seen = new Set()
  const add = (item) => {
    const key = `${item.name}(${item.params})`
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(item)
  }

  if (classInfo.superClass) {
    const sup = projectClasses.find((c) => c.name === classInfo.superClass || c.qualifiedName === classInfo.superClass)
    for (const meth of sup?.methods || []) {
      if (!meth.isStatic && meth.visibility !== 'private') {
        add({ name: meth.name, returnType: meth.returnType, params: meth.params || '', sourceClass: sup.name })
      }
    }
  }
  for (const ifaceName of classInfo.interfaces || []) {
    const iface = projectClasses.find((c) => c.name === ifaceName || c.qualifiedName === ifaceName)
    for (const meth of iface?.methods || []) {
      if (!meth.isStatic) {
        add({ name: meth.name, returnType: meth.returnType, params: meth.params || '', sourceClass: iface.name })
      }
    }
    if (ifaceName === 'Runnable') add({ name: 'run', returnType: 'void', params: '', sourceClass: 'Runnable' })
    if (ifaceName === 'Comparable') add({ name: 'compareTo', returnType: 'int', params: `${classInfo.name} o`, sourceClass: 'Comparable' })
  }

  add({ name: 'toString', returnType: 'String', params: '', sourceClass: 'Object' })
  add({ name: 'equals', returnType: 'boolean', params: 'Object obj', sourceClass: 'Object' })
  add({ name: 'hashCode', returnType: 'int', params: '', sourceClass: 'Object' })
  return candidates
}

export function generateOverrideMethods(source, classInfo, selectedMethods = [], insertLine = null) {
  if (!classInfo || !selectedMethods.length) return null
  const nl = getNewline(source)
  const ind = classInfo.memberIndent
  const bodyInd = ind + classInfo.unitIndent
  const blocks = selectedMethods.map((meth) => {
    const ret = meth.returnType || 'void'
    let returnLine = ''
    if (ret === 'boolean') returnLine = `${nl}${bodyInd}return false;`
    else if (/^(?:int|long|short|byte|char)$/.test(ret)) returnLine = `${nl}${bodyInd}return 0;`
    else if (/^(?:double|float)$/.test(ret)) returnLine = `${nl}${bodyInd}return 0.0;`
    else if (ret !== 'void') returnLine = `${nl}${bodyInd}return null;`
    else returnLine = `${nl}${bodyInd}`
    return [
      `${ind}@Override`,
      `${ind}public ${ret} ${meth.name}(${meth.params || ''}) {${returnLine}`,
      `${ind}}`
    ].join(nl)
  })
  return insertMemberBlock(source, classInfo, blocks.join(`${nl}${nl}`), insertLine)
}

function collectLocalScopeTypes(source, upToOffset) {
  const code = maskJavaNonCode(source).slice(0, upToOffset)
  const types = new Map()
  const declRe = /(?:^|[;{}])\s*(?:final\s+)?([\w$.<>[\]]+)\s+([A-Za-z_$][\w$]*)\s*(?:=|;|,|\))/g
  let m
  while ((m = declRe.exec(code)) !== null) {
    if (!JAVA_KEYWORDS.has(m[1]) || /^(?:int|long|double|float|boolean|char|byte|short|var)$/.test(m[1])) {
      types.set(m[2], m[1])
    }
  }
  return types
}

export function extractVariable(source, selectionStart, selectionEnd, varName = 'extracted') {
  if (!source || selectionStart >= selectionEnd) return null
  const expr = source.slice(selectionStart, selectionEnd).trim()
  if (!expr || /[;{}]/.test(maskJavaNonCode(expr)) || expr.includes('\n')) return null
  if (!/^[A-Za-z_$][\w$]*$/.test(varName) || JAVA_KEYWORDS.has(varName)) return null

  const nl = getNewline(source)
  const lineStart = source.lastIndexOf('\n', selectionStart - 1) + 1
  const indent = /^[\t ]*/.exec(source.slice(lineStart))?.[0] || ''
  const scopeTypes = collectLocalScopeTypes(source, selectionStart)
  const varType = inferExpressionType(expr, scopeTypes)
  const declLine = `${indent}${varType} ${varName} = ${expr};${nl}`

  const replaced = source.slice(0, lineStart) + declLine + source.slice(lineStart, selectionStart) + varName + source.slice(selectionEnd)
  return {
    source: replaced,
    caret: lineStart + declLine.length + (selectionStart - lineStart) + varName.length
  }
}

export function extractConstant(source, selectionStart, selectionEnd, constName = 'EXTRACTED_CONST') {
  if (!source || selectionStart >= selectionEnd) return null
  const expr = source.slice(selectionStart, selectionEnd).trim()
  if (!expr || /[;{}]/.test(maskJavaNonCode(expr)) || expr.includes('\n')) return null
  if (!/^[A-Za-z_$][\w$]*$/.test(constName) || JAVA_KEYWORDS.has(constName)) return null

  const line = offsetToLine(source, selectionStart)
  const classInfo = inspectEnclosingJavaClass(source, line)
  if (!classInfo) return null

  const nl = getNewline(source)
  const constType = inferConstantType(expr)
  const constLine = `${nl}${classInfo.memberIndent}private static final ${constType} ${constName} = ${expr};`
  const insertAt = classInfo.openBrace + 1
  const withReplace = source.slice(0, selectionStart) + constName + source.slice(selectionEnd)
  const finalSource = withReplace.slice(0, insertAt) + constLine + withReplace.slice(insertAt)
  return {
    source: finalSource,
    caret: selectionStart + constLine.length + constName.length
  }
}

export function extractMethod(source, selectionStart, selectionEnd, methodName = 'extractedMethod') {
  if (!source || selectionStart >= selectionEnd) return null
  if (!/^[A-Za-z_$][\w$]*$/.test(methodName) || JAVA_KEYWORDS.has(methodName)) return null

  const rawSelection = source.slice(selectionStart, selectionEnd)
  const trimmed = rawSelection.trim()
  if (!trimmed) return null

  const line = offsetToLine(source, selectionStart)
  const outline = javaOutline('File.java', source)
  const enclosingMethod = outline.filter((item) => item.kind === 'method' && line >= item.startLine && line <= item.endLine).at(-1)
  if (!enclosingMethod) return null

  const code = maskJavaNonCode(source)
  const nl = getNewline(source)
  const unitIndent = detectUnitIndent(source)
  const methodLineStart = code.lastIndexOf('\n', enclosingMethod.offset - 1) + 1
  const methodIndent = /^[\t ]*/.exec(source.slice(methodLineStart))?.[0] || unitIndent
  const bodyIndent = methodIndent + unitIndent

  const isStatic = /\bstatic\b/.test(code.slice(enclosingMethod.offset, code.indexOf('(', enclosingMethod.offset)))
  const scopeTypes = collectLocalScopeTypes(source, selectionStart)
  const usedIds = new Set([...maskJavaNonCode(trimmed).matchAll(/\b([A-Za-z_$][\w$]*)\b/g)].map((m) => m[1]))
  const paramEntries = [...scopeTypes.entries()].filter(([name, type]) => usedIds.has(name) && type !== 'var')
  const paramsSig = paramEntries.map(([name, type]) => `${type} ${name}`).join(', ')
  const argsList = paramEntries.map(([name]) => name).join(', ')

  const isStatement = /[;{}]\s*$/.test(trimmed) || trimmed.includes('\n')
  const retType = isStatement ? 'void' : inferExpressionType(trimmed, scopeTypes).replace(/^var$/, 'Object')
  const callText = isStatement ? `${methodName}(${argsList});` : `${methodName}(${argsList})`

  const bodyLines = isStatement
    ? trimmed.split(/\r?\n/).map((l) => `${bodyIndent}${l.trim()}`).join(nl)
    : `${bodyIndent}return ${trimmed};`

  const methodBlock = [
    '',
    `${methodIndent}private ${isStatic ? 'static ' : ''}${retType} ${methodName}(${paramsSig}) {`,
    bodyLines,
    `${methodIndent}}`
  ].join(nl)

  const methodEndOffset = lineStartOffset(source, enclosingMethod.endLine + 1)
  const safeInsert = Math.min(source.length, Math.max(selectionEnd, methodEndOffset))
  const beforeSel = source.slice(0, selectionStart)
  const between = source.slice(selectionEnd, safeInsert)
  const afterMethod = source.slice(safeInsert)

  const nextSource = beforeSel + callText + between + methodBlock + (afterMethod.startsWith('\n') ? '' : nl) + afterMethod
  return {
    source: nextSource,
    caret: beforeSel.length + callText.length
  }
}

export function optimizeJavaImports(source = '') {
  if (!source) return source
  const cleaned = cleanUnusedJavaImports(source)
  const nl = getNewline(cleaned)
  const lines = cleaned.split(/\r?\n/)
  const importLines = []
  let firstImportIdx = -1
  let lastImportIdx = -1

  for (let i = 0; i < lines.length; i++) {
    if (/^\s*import\s+(?:static\s+)?[\w.$]+(?:\.\*)?\s*;/.test(lines[i])) {
      if (firstImportIdx < 0) firstImportIdx = i
      lastImportIdx = i
      importLines.push(lines[i].trim())
    }
  }
  if (importLines.length <= 1) return cleaned

  const staticImps = [...new Set(importLines.filter((l) => l.startsWith('import static ')))].sort()
  const javaImps = [...new Set(importLines.filter((l) => !l.startsWith('import static ') && /^import\s+javax?\./.test(l)))].sort()
  const otherImps = [...new Set(importLines.filter((l) => !l.startsWith('import static ') && !/^import\s+javax?\./.test(l)))].sort()

  const groups = [otherImps, javaImps, staticImps].filter((g) => g.length > 0)
  const sortedBlock = groups.map((g) => g.join(nl)).join(nl + nl)
  const nextLines = [
    ...lines.slice(0, firstImportIdx),
    ...sortedBlock.split(nl),
    ...lines.slice(lastImportIdx + 1)
  ]
  return nextLines.join(nl)
}
