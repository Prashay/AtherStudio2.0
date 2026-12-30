const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { resolveJavaTool } = require('./maven')

const run = promisify(execFile)

const DOCS_BASE = 'https://docs.oracle.com/en/java/javase/17/docs/api/'
const LOCAL_DATA_PATH = path.join(__dirname, 'data', 'jdk-full-docs.json')
const USER_CACHE_DIR = path.join(os.homedir(), '.aether-studio')
const USER_DATA_PATH = path.join(USER_CACHE_DIR, 'jdk-full-docs-17.json')

let memoryStore = null
let loadingPromise = null
let syncPromise = null

function resolveExistingDocsPath() {
  if (fsSync.existsSync(LOCAL_DATA_PATH)) return LOCAL_DATA_PATH
  if (fsSync.existsSync(USER_DATA_PATH)) return USER_DATA_PATH
  return null
}

function resolveWritableDocsPath() {
  try {
    const dir = path.dirname(LOCAL_DATA_PATH)
    fsSync.mkdirSync(dir, { recursive: true })
    fsSync.accessSync(dir, fsSync.constants.W_OK)
    return LOCAL_DATA_PATH
  } catch {
    fsSync.mkdirSync(USER_CACHE_DIR, { recursive: true })
    return USER_DATA_PATH
  }
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && parsed.classes && parsed.imports) return parsed
  } catch {}
  return null
}

function findLocalSrcZip() {
  const { home } = resolveJavaTool('java', 17)
  const candidates = [
    home ? path.join(home, 'lib', 'src.zip') : null,
    process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'lib', 'src.zip') : null,
    home ? path.join(home, 'src.zip') : null
  ].filter(Boolean)
  return candidates.find((p) => fsSync.existsSync(p)) || null
}

function stripHtmlTags(html = '') {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:p|br|li|div|dd|dt|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function downloadOracleIndexFallback(outPath) {
  const [typeRes, memberRes] = await Promise.all([
    fetch(`${DOCS_BASE}type-search-index.js`, { signal: AbortSignal.timeout(20000) }),
    fetch(`${DOCS_BASE}member-search-index.js`, { signal: AbortSignal.timeout(25000) })
  ])
  if (!typeRes.ok || !memberRes.ok) {
    throw new Error('Failed to download Oracle Java 17 Javadoc search indexes.')
  }
  const parseIndexScript = (text) => {
    const start = text.indexOf('[')
    const end = text.lastIndexOf(']')
    if (start < 0 || end <= start) return []
    return JSON.parse(text.slice(start, end + 1))
  }
  const typesRaw = parseIndexScript(await typeRes.text())
  const membersRaw = parseIndexScript(await memberRes.text())

  const imports = {}
  const classes = {}
  for (const t of typesRaw) {
    if (!t || !t.p || !t.l) continue
    if (!(t.p.startsWith('java.') || t.p.startsWith('javax.'))) continue
    const qualified = `${t.p}.${t.l}`
    if (t.p !== 'java.lang' && !imports[t.l]) imports[t.l] = qualified
    classes[qualified] = {
      m: t.m || 'java.base',
      k: 'class',
      s: [],
      d: '',
      c: [],
      f: [],
      ms: []
    }
  }
  for (const mem of membersRaw) {
    if (!mem || !mem.p || !mem.c || !mem.l) continue
    const qualified = `${mem.p}.${mem.c}`
    const cls = classes[qualified]
    if (!cls) continue
    const label = String(mem.l)
    const paren = label.indexOf('(')
    if (paren >= 0) {
      const mName = label.slice(0, paren)
      const params = label.slice(paren + 1, label.endsWith(')') ? -1 : undefined)
      if (mName === mem.c) cls.c.push([params, ''])
      else cls.ms.push([mName, '', params, 0, ''])
    } else {
      cls.f.push([label, '', 0, ''])
    }
  }

  const payload = { version: '17', source: 'oracle-index', imports, classes }
  await fs.writeFile(outPath, JSON.stringify(payload), 'utf8')
  return payload
}

async function fetchOracleClassJavadoc(qualifiedName, moduleName) {
  const rel = `${moduleName || 'java.base'}/${qualifiedName.replace(/\./g, '/')}.html`
  try {
    const res = await fetch(`${DOCS_BASE}${rel}`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const html = await res.text()
    const classBlockMatch = /<section class="class-description"[\s\S]*?<div class="block">([\s\S]*?)<\/div>/i.exec(html)
    const classDoc = classBlockMatch ? stripHtmlTags(classBlockMatch[1]).slice(0, 900) : ''
    const memberDocs = new Map()
    const detailRegex = /<section class="detail" id="([^"]+)">[\s\S]*?<div class="block">([\s\S]*?)<\/div>/gi
    let m
    while ((m = detailRegex.exec(html)) !== null) {
      const id = m[1]
      const clean = stripHtmlTags(m[2]).slice(0, 700)
      if (clean && !memberDocs.has(id)) memberDocs.set(id, clean)
      const shortName = id.split('(')[0]
      if (clean && !memberDocs.has(shortName)) memberDocs.set(shortName, clean)
    }
    return { classDoc, memberDocs, url: `${DOCS_BASE}${rel}` }
  } catch {
    return null
  }
}

async function syncFullJdkDocs({ force = false } = {}) {
  if (syncPromise) return syncPromise
  syncPromise = (async () => {
    try {
      const existingPath = !force ? resolveExistingDocsPath() : null
      if (existingPath) {
        const cached = await readJsonSafe(existingPath)
        if (cached) {
          memoryStore = cached
          return { source: cached.source || 'local-cache', path: existingPath, classesCount: Object.keys(cached.classes).length }
        }
      }

      const outPath = resolveWritableDocsPath()
      const srcZip = findLocalSrcZip()
      if (srcZip) {
        const backendDir = __dirname.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
        const extractor = path.join(backendDir, 'JdkDocExtractor.java')
        const { bin: javaBin, home } = resolveJavaTool('java', 17)
        const env = { ...process.env }
        if (home) env.JAVA_HOME = home
        const frontendOut = path.join(os.tmpdir(), 'aether-jdk-catalog-tmp.json')
        await run(javaBin, ['-Dfile.encoding=UTF-8', extractor, frontendOut, outPath, srcZip], {
          env, timeout: 60000, maxBuffer: 1024 * 1024, windowsHide: true
        })
        await fs.rm(frontendOut, { force: true }).catch(() => {})
        const parsed = await readJsonSafe(outPath)
        if (parsed) {
          parsed.source = 'jdk-src-zip'
          memoryStore = parsed
          return { source: 'jdk-src-zip', path: outPath, classesCount: Object.keys(parsed.classes).length }
        }
      }

      const downloaded = await downloadOracleIndexFallback(outPath)
      memoryStore = downloaded
      return { source: 'oracle-download', path: outPath, classesCount: Object.keys(downloaded.classes).length }
    } finally {
      syncPromise = null
    }
  })()
  return syncPromise
}

async function getDocsStore() {
  if (memoryStore) return memoryStore
  if (loadingPromise) return loadingPromise
  loadingPromise = (async () => {
    try {
      const existing = resolveExistingDocsPath()
      if (existing) {
        const parsed = await readJsonSafe(existing)
        if (parsed) {
          memoryStore = parsed
          return memoryStore
        }
      }
      await syncFullJdkDocs().catch(() => {})
      return memoryStore
    } finally {
      loadingPromise = null
    }
  })()
  return loadingPromise
}

function resolveQualifiedType(store, query, pkgHint = '') {
  if (!store || !query) return null
  const clean = String(query).trim().replace(/<.*$/, '').replace(/\[\]$/, '')
  if (store.classes[clean]) return clean
  if (pkgHint && store.classes[`${pkgHint}.${clean}`]) return `${pkgHint}.${clean}`
  if (store.classes[`java.lang.${clean}`]) return `java.lang.${clean}`
  const mapped = store.imports?.[clean]
  if (mapped && store.classes[mapped]) return mapped
  return null
}

function buildDocUrl(version, modName, qualifiedName, memberName = '') {
  const rel = `${modName || 'java.base'}/${qualifiedName.replace(/\./g, '/')}.html`
  const anchor = memberName ? `#${encodeURIComponent(memberName)}` : ''
  return `https://docs.oracle.com/en/java/javase/${version || '17'}/docs/api/${rel}${anchor}`
}

function mountJdkDocs(app) {
  app.get('/api/java/jdk-docs/status', async (_req, res) => {
    const store = memoryStore || (resolveExistingDocsPath() ? await getDocsStore() : null)
    res.json({
      ready: Boolean(store),
      version: store?.version || '17',
      source: store?.source || (resolveExistingDocsPath() ? 'local' : 'none'),
      classesCount: store ? Object.keys(store.classes).length : 0,
      importsCount: store ? Object.keys(store.imports).length : 0
    })
  })

  app.post('/api/java/jdk-docs/sync', async (req, res) => {
    try {
      const info = await syncFullJdkDocs({ force: Boolean(req.body?.force) })
      res.json({ ok: true, ...info })
    } catch (error) {
      res.status(503).json({ ok: false, error: error.message || 'Failed to sync Java documentation.' })
    }
  })

  app.get('/api/java/jdk-doc', async (req, res) => {
    try {
      const store = await getDocsStore()
      if (!store) return res.status(503).json({ error: 'JDK Javadoc index is not ready yet.' })
      const name = String(req.query.name || '').trim()
      const member = String(req.query.member || '').trim()
      const pkg = String(req.query.pkg || '').trim()
      if (!name) return res.status(400).json({ error: 'Missing query parameter: name' })

      const qualified = resolveQualifiedType(store, name, pkg)
      if (!qualified) return res.status(404).json({ error: `JDK type '${name}' not found.` })
      const cls = store.classes[qualified]

      // Enrich missing doc text lazily from Oracle online HTML if index came from element/search index
      if (!cls.d && !findLocalSrcZip()) {
        const fetched = await fetchOracleClassJavadoc(qualified, cls.m)
        if (fetched) {
          if (fetched.classDoc) cls.d = fetched.classDoc
          for (const mt of cls.ms || []) {
            const doc = fetched.memberDocs.get(mt[0])
            if (doc && !mt[4]) mt[4] = doc
          }
          for (const fl of cls.f || []) {
            const doc = fetched.memberDocs.get(fl[0])
            if (doc && !fl[3]) fl[3] = doc
          }
        }
      }

      if (member) {
        const queue = [qualified]
        const visited = new Set()
        const matchingMethods = []
        const matchingFields = []
        while (queue.length && visited.size < 25) {
          const curQ = queue.shift()
          if (visited.has(curQ)) continue
          visited.add(curQ)
          const curCls = store.classes[curQ]
          if (!curCls) continue
          for (const mt of curCls.ms || []) {
            if (mt[0] === member) {
              matchingMethods.push({
                owner: curQ,
                name: mt[0],
                returnType: mt[1],
                params: mt[2],
                isStatic: Boolean(mt[3]),
                javadoc: mt[4] || ''
              })
            }
          }
          for (const fl of curCls.f || []) {
            if (fl[0] === member) {
              matchingFields.push({
                owner: curQ,
                name: fl[0],
                type: fl[1],
                isStatic: Boolean(fl[2]),
                javadoc: fl[3] || ''
              })
            }
          }
          for (const pName of curCls.s || []) {
            const pq = resolveQualifiedType(store, pName, curQ.slice(0, curQ.lastIndexOf('.')))
            if (pq && !visited.has(pq)) queue.push(pq)
          }
        }
        return res.json({
          qualifiedName: qualified,
          simpleName: qualified.split('.').at(-1),
          module: cls.m,
          kind: cls.k,
          javadoc: cls.d || '',
          url: buildDocUrl(store.version, cls.m, qualified, member),
          methods: matchingMethods,
          fields: matchingFields
        })
      }

      res.json({
        qualifiedName: qualified,
        simpleName: qualified.split('.').at(-1),
        module: cls.m,
        kind: cls.k,
        parents: cls.s || [],
        javadoc: cls.d || '',
        url: buildDocUrl(store.version, cls.m, qualified),
        constructors: (cls.c || []).map((c) => ({ params: c[0], javadoc: c[1] || '' })),
        fields: (cls.f || []).map((f) => ({ name: f[0], type: f[1], isStatic: Boolean(f[2]), javadoc: f[3] || '' })),
        methods: (cls.ms || []).map((m) => ({ name: m[0], returnType: m[1], params: m[2], isStatic: Boolean(m[3]), javadoc: m[4] || '' }))
      })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })
}

module.exports = { mountJdkDocs, getDocsStore, syncFullJdkDocs }
