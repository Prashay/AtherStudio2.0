import jdkCatalog from './data/jdkCatalog.json' with { type: 'json' }

const DOCS_ROOT = `https://docs.oracle.com/en/java/javase/${jdkCatalog.version || '17'}/docs/api/`

export const JDK_VERSION = jdkCatalog.version || '17'
export const JDK_IMPORTS = jdkCatalog.imports || {}
const JDK_CLASSES = jdkCatalog.classes || {}

const PRIORITY_PREFIXES = new Set([
  'java.lang',
  'java.util',
  'java.util.stream',
  'java.util.concurrent',
  'java.util.function',
  'java.util.regex',
  'java.io',
  'java.nio.file',
  'java.time',
  'java.math',
  'java.net.http',
  'java.net'
])

const LOW_SIGNAL_OBJECT_METHODS = new Set(['wait', 'notify', 'notifyAll', 'finalize', 'clone'])

const cleanBaseType = (raw = '') =>
  String(raw || '')
    .replace(/<[\s\S]*$/g, '')
    .replace(/\[\]/g, '')
    .trim()

export function extractFileImports(code = '') {
  return [...String(code || '').matchAll(/^\s*import\s+(?:static\s+)?([\w.$]+(?:\.\*)?)\s*;/gm)].map((m) => m[1])
}

export function resolveJdkImport(simpleName) {
  return JDK_IMPORTS[simpleName] || null
}

export function resolveJdkQualified(typeNameOrQualified, importsList = []) {
  const clean = cleanBaseType(typeNameOrQualified)
  if (!clean) return null
  if (JDK_CLASSES[clean]) return clean
  if (clean.includes('.')) {
    const simple = clean.split('.').at(-1)
    if (JDK_CLASSES[`java.lang.${simple}`]) return `java.lang.${simple}`
    return null
  }
  for (const imp of importsList) {
    if (imp.endsWith(`.${clean}`) && JDK_CLASSES[imp]) return imp
    if (imp.endsWith('.*')) {
      const cand = `${imp.slice(0, -1)}${clean}`
      if (JDK_CLASSES[cand]) return cand
    }
  }
  if (JDK_CLASSES[`java.lang.${clean}`]) return `java.lang.${clean}`
  const mapped = JDK_IMPORTS[clean]
  if (mapped && JDK_CLASSES[mapped]) return mapped
  return null
}

const hierarchyCache = new Map()

function getHierarchy(qualifiedName) {
  if (!qualifiedName || !JDK_CLASSES[qualifiedName]) return []
  const cached = hierarchyCache.get(qualifiedName)
  if (cached) return cached
  const order = []
  const visited = new Set()
  const queue = [qualifiedName]
  while (queue.length && visited.size < 30) {
    const cur = queue.shift()
    if (!cur || visited.has(cur) || !JDK_CLASSES[cur]) continue
    visited.add(cur)
    order.push(cur)
    const entry = JDK_CLASSES[cur]
    const curPkg = cur.slice(0, cur.lastIndexOf('.'))
    for (const parentSimple of entry.s || []) {
      const parentQual =
        JDK_CLASSES[`${curPkg}.${parentSimple}`] ? `${curPkg}.${parentSimple}`
          : JDK_CLASSES[`java.lang.${parentSimple}`] ? `java.lang.${parentSimple}`
            : (JDK_IMPORTS[parentSimple] && JDK_CLASSES[JDK_IMPORTS[parentSimple]]) ? JDK_IMPORTS[parentSimple]
              : null
      if (parentQual && !visited.has(parentQual)) queue.push(parentQual)
    }
  }
  if (!visited.has('java.lang.Object') && JDK_CLASSES['java.lang.Object']) {
    order.push('java.lang.Object')
  }
  hierarchyCache.set(qualifiedName, order)
  return order
}

function getOwnClassHierarchyOnly(qualifiedName) {
  if (!qualifiedName || !JDK_CLASSES[qualifiedName]) return []
  return getHierarchy(qualifiedName)
}

export function getJdkDocUrl(qualifiedName, moduleName = 'java.base', memberName = '') {
  if (!qualifiedName) return `${DOCS_ROOT}index.html`
  const pkgAndCls = qualifiedName.replace(/\./g, '/')
  const base = `${DOCS_ROOT}${moduleName || 'java.base'}/${pkgAndCls}.html`
  return memberName ? `${base}#${encodeURIComponent(memberName)}` : base
}

export function getJdkClassMembers(typeNameOrQualified, { staticOnly = false, instanceOnly = false, imports = [] } = {}) {
  const qualified = resolveJdkQualified(typeNameOrQualified, imports)
  if (!qualified) return []
  const chain = getOwnClassHierarchyOnly(qualified)
  const items = []
  const seen = new Set()

  for (let cIdx = 0; cIdx < chain.length; cIdx++) {
    const ownerQ = chain[cIdx]
    const cls = JDK_CLASSES[ownerQ]
    if (!cls) continue
    const isInheritedObject = ownerQ === 'java.lang.Object' && qualified !== 'java.lang.Object'

    for (const fl of cls.f || []) {
      const [name, type, isStaticFlag, doc] = fl
      const isStatic = Boolean(isStaticFlag)
      if (staticOnly && !isStatic) continue
      if (instanceOnly && isStatic) continue
      if (staticOnly && ownerQ !== qualified) continue
      const key = `f:${name}`
      if (seen.has(key)) continue
      seen.add(key)
      items.push({
        name,
        insertText: name,
        displayText: name,
        type: type || 'Object',
        kind: 'member',
        badge: 'f',
        isStatic,
        detail: `${name}: ${type || 'Object'}`,
        doc: doc || '',
        owner: ownerQ,
        lowPriority: isInheritedObject
      })
    }

    for (const mt of cls.ms || []) {
      const [name, retType, params, isStaticFlag, doc] = mt
      const isStatic = Boolean(isStaticFlag)
      if (staticOnly && !isStatic) continue
      if (instanceOnly && isStatic) continue
      if (staticOnly && ownerQ !== qualified) continue
      if (isInheritedObject && LOW_SIGNAL_OBJECT_METHODS.has(name)) continue
      const key = `m:${name}(${params || ''})`
      if (seen.has(key)) continue
      seen.add(key)
      items.push({
        name,
        insertText: `${name}()`,
        displayText: `${name}(${params || ''})`,
        type: retType || 'void',
        kind: 'method',
        badge: 'm',
        isStatic,
        caretOffsetDelta: name.length + (params ? 1 : 2),
        detail: `${name}(${params || ''}): ${retType || 'void'}`,
        doc: doc || '',
        owner: ownerQ,
        lowPriority: isInheritedObject
      })
    }
  }
  return items
}

export function getJdkOverloads(typeNameOrQualified, methodName, { staticOnly = false, imports = [] } = {}) {
  const qualified = resolveJdkQualified(typeNameOrQualified, imports)
  if (!qualified || !methodName) return []
  const chain = getHierarchy(qualified)
  const out = []
  const seen = new Set()
  for (const ownerQ of chain) {
    const cls = JDK_CLASSES[ownerQ]
    if (!cls) continue
    if (staticOnly && ownerQ !== qualified) continue
    for (const mt of cls.ms || []) {
      const [name, retType, params, isStaticFlag, doc] = mt
      if (name !== methodName) continue
      if (staticOnly && !isStaticFlag) continue
      const sigKey = `${retType || 'void'}|${params || ''}`
      if (seen.has(sigKey)) continue
      seen.add(sigKey)
      out.push({
        params: params || '',
        returnType: retType || 'void',
        doc: doc || '',
        owner: ownerQ
      })
    }
  }
  return out
}

export function getJdkConstructors(typeNameOrQualified, { imports = [] } = {}) {
  const qualified = resolveJdkQualified(typeNameOrQualified, imports)
  if (!qualified) return []
  const cls = JDK_CLASSES[qualified]
  if (!cls) return []
  const simple = qualified.split('.').at(-1)
  return (cls.c || []).map(([params, doc]) => ({
    params: params || '',
    returnType: simple,
    doc: doc || ''
  }))
}

export function getJdkQuickDocEntry(typeNameOrQualified, memberName = null, { imports = [] } = {}) {
  const clean = cleanBaseType(typeNameOrQualified)
  const qualified = resolveJdkQualified(clean, imports) || (!clean.includes('.') ? JDK_IMPORTS[clean] : null)
  if (!qualified) return null
  const cls = JDK_CLASSES[qualified]
  const simple = qualified.split('.').at(-1)
  const mod = cls?.m || 'java.base'

  if (memberName && cls) {
    const chain = getHierarchy(qualified)
    for (const ownerQ of chain) {
      const ownerCls = JDK_CLASSES[ownerQ]
      if (!ownerCls) continue
      const mt = (ownerCls.ms || []).find((x) => x[0] === memberName)
      if (mt) {
        const [, retType, params, , doc] = mt
        return {
          title: `${simple}.${memberName}`,
          signature: `${retType || 'void'} ${memberName}(${params || ''})`,
          location: ownerQ,
          javadoc: doc || ownerCls.d || '',
          url: getJdkDocUrl(ownerQ, ownerCls.m || 'java.base', memberName),
          docQuery: { name: ownerQ, member: memberName }
        }
      }
      const fl = (ownerCls.f || []).find((x) => x[0] === memberName)
      if (fl) {
        const [, fType, , doc] = fl
        return {
          title: `${simple}.${memberName}`,
          signature: `${fType || 'Object'} ${memberName}`,
          location: ownerQ,
          javadoc: doc || ownerCls.d || '',
          url: getJdkDocUrl(ownerQ, ownerCls.m || 'java.base', memberName),
          docQuery: { name: ownerQ, member: memberName }
        }
      }
    }
  }

  const pkg = qualified.slice(0, qualified.lastIndexOf('.'))
  return {
    title: simple,
    signature: `${cls?.k || 'class'} ${qualified}`,
    location: pkg,
    javadoc: cls?.d || `Java ${JDK_VERSION} Standard Library type (${qualified})`,
    url: getJdkDocUrl(qualified, mod),
    docQuery: { name: qualified, member: memberName || '' }
  }
}

let cachedJdkTypes = null
export function getJdkTypesList() {
  if (cachedJdkTypes) return cachedJdkTypes
  const list = []
  const seen = new Set()

  // Include java.lang classes directly (auto-imported)
  for (const [qualified, cls] of Object.entries(JDK_CLASSES)) {
    if (!qualified.startsWith('java.lang.')) continue
    const pkg = qualified.slice(0, qualified.lastIndexOf('.'))
    if (pkg !== 'java.lang') continue
    const name = qualified.slice('java.lang.'.length)
    if (!name || name.includes('.')) continue
    seen.add(qualified)
    list.push({
      name,
      insertText: name,
      displayText: name,
      type: 'java.lang',
      kind: 'type',
      badge: 'C',
      importQualified: null,
      detail: qualified,
      doc: cls.d || '',
      coreRank: 0
    })
  }

  // Include all 3,152 importable JDK types
  for (const [name, qualified] of Object.entries(JDK_IMPORTS)) {
    if (!qualified || seen.has(qualified)) continue
    seen.add(qualified)
    const pkg = qualified.slice(0, qualified.lastIndexOf('.'))
    const cls = JDK_CLASSES[qualified]
    list.push({
      name,
      insertText: name,
      displayText: name,
      type: pkg,
      kind: 'type',
      badge: 'C',
      importQualified: qualified,
      detail: qualified,
      doc: cls?.d || '',
      coreRank: PRIORITY_PREFIXES.has(pkg) ? 0 : (cls ? 1 : 2)
    })
  }
  cachedJdkTypes = list
  return list
}

const remoteDocCache = new Map()
export async function fetchBackendJdkDoc(name, member = '', pkg = '') {
  if (!name || import.meta.env.MODE === 'pages') return null
  const key = `${pkg}:${name}#${member}`
  if (remoteDocCache.has(key)) return remoteDocCache.get(key)
  try {
    const qs = new URLSearchParams({ name })
    if (member) qs.set('member', member)
    if (pkg) qs.set('pkg', pkg)
    const res = await fetch(`/api/java/jdk-doc?${qs.toString()}`)
    if (!res.ok) return null
    const data = await res.json()
    remoteDocCache.set(key, data)
    return data
  } catch {
    return null
  }
}
