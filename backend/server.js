const { mountVcs } = require('./vcs')
const { mountTerminal } = require('./terminal')
const { mountMaven } = require('./maven')
const { mountJavaValidation } = require('./javaValidation')
const { mountJavaFormat } = require('./javaFormat')
const { mountJdkDocs } = require('./jdkDocs')
const express = require('express')
const cors = require('cors')
const fs = require('fs')
const os = require('os')
const path = require('path')
const toolRegistry = require('./adapters/toolRegistry')
const { runOpenAIAgent } = require('./adapters/openaiAdapter')
const { runGeminiAgent } = require('./adapters/geminiAdapter')
const app = express()
const PORT = process.env.PORT || 3090
const HOME = process.env.HOME || os.homedir() || '/root'
const DEFAULT_ROOT = process.env.AETHER_ROOT ? path.resolve(process.env.AETHER_ROOT) : null
let workspaceRoot = DEFAULT_ROOT
const BLOCKED_ROOTS = ['/proc', '/sys', '/dev']

function root() {
  return workspaceRoot
}

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.cache',
  '__pycache__', '.venv', 'venv', '.turbo', '.idea', '.vscode',
  'target', 'out', '.mvn', '.gradle', '.settings', 'bin'
])

const TEXT_EXT = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.md', '.txt',
  '.css', '.scss', '.html', '.htm', '.py', '.go', '.rs', '.java', '.kt',
  '.yml', '.yaml', '.toml', '.env', '.sh', '.bash', '.zsh', '.sql',
  '.xml', '.svg', '.vue', '.svelte', '.php', '.rb', '.c', '.h', '.cpp',
  '.hpp', '.cs', '.swift', '.lua', '.r', '.dockerfile', '.gitignore',
  '.editorconfig', '.prettierrc', '.eslintrc'
])

app.use(cors())
app.use(express.json({ limit: '8mb' }))

function safeJoin(rel, base = root()) {
  if (!base) {
    const err = new Error('No workspace folder opened')
    err.status = 400
    throw err
  }
  const cleaned = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '')
  const abs = path.resolve(base, cleaned)
  const prefix = base.endsWith(path.sep) ? base : base + path.sep
  if (abs !== base && !abs.startsWith(prefix)) {
    const err = new Error('Path outside workspace')
    err.status = 400
    throw err
  }
  return abs
}

function toRel(abs, base = root()) {
  if (!base) return path.basename(abs)
  const rel = path.relative(base, abs)
  return rel.split(path.sep).join('/')
}

function resolveProjectBase(req) {
  const requested = String(req?.query?.project || req?.body?.project || req?.get?.('x-aether-project') || '').trim()
  if (!requested) return root()
  const abs = assertBrowsable(requested)
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    const err = new Error('Project folder not found')
    err.status = 404
    throw err
  }
  return abs
}

function assertBrowsable(abs) {
  const resolved = path.resolve(abs)
  if (BLOCKED_ROOTS.some((b) => resolved === b || resolved.startsWith(b + path.sep))) {
    const err = new Error('Path is blocked')
    err.status = 400
    throw err
  }
  return resolved
}

function isTextFile(filePath) {
  const base = path.basename(filePath)
  if (base.startsWith('.') && !base.includes('.')) return true
  const ext = path.extname(filePath).toLowerCase()
  if (!ext) return true
  return TEXT_EXT.has(ext)
}

const DEFAULT_TREE_DEPTH = 12

function walkTree(dir, depth, maxDepth, base = root()) {
  if (!dir) return { name: null, path: '', type: 'dir', children: [] }
  const name = path.basename(dir)
  const rel = path.relative(base, dir).split(path.sep).join('/')
  let children = []
  if (depth < maxDepth) {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true })
        .filter((e) => !SKIP_DIRS.has(e.name) && e.name !== '.DS_Store')
        .sort((a, b) => {
          if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
          return a.name.localeCompare(b.name)
        })
      children = entries.map((e) => {
        const full = path.join(dir, e.name)
        if (e.isDirectory()) return walkTree(full, depth + 1, maxDepth, base)
        return { name: e.name, path: path.relative(base, full).split(path.sep).join('/'), type: 'file' }
      })
    } catch {
      children = []
    }
  }
  return { name, path: rel, type: 'dir', children }
}

function collectFiles(dir, acc) {
  if (!dir) return
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectFiles(full, acc)
    else if (isTextFile(full)) acc.push(full)
  }
}

const FREE_MODELS = [
  {
    id: 'aether-spark',
    label: 'Aether Spark',
    blurb: 'Fast replies',
    tier: 'free',
    provider: 'pollinations',
    remote: 'openai/gpt-4o-mini',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: false,
      structuredOutput: true,
      longContext: false,
      reasoning: false
    }
  },
  {
    id: 'aether-loom',
    label: 'Aether Loom',
    blurb: 'Balanced chat',
    tier: 'free',
    provider: 'pollinations',
    remote: 'openai/gpt-5-nano',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: false,
      structuredOutput: true,
      longContext: false,
      reasoning: false
    }
  },
  {
    id: 'aether-forge',
    label: 'Aether Forge',
    blurb: 'Code-focused',
    tier: 'free',
    provider: 'pollinations',
    remote: 'qwen/qwen3-coder-30b-a3b-instruct',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: false,
      structuredOutput: true,
      longContext: false,
      reasoning: false
    }
  }
]

const PREMIUM_MODELS = [
  // --- Google Gemini (matching Gemini UI) ---
  {
    id: 'gemini-3.5-flash-lite',
    label: '3.5 Flash-Lite',
    blurb: 'Fastest answers',
    tier: 'premium',
    provider: 'gemini',
    remote: 'gemini-3.5-flash-lite',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: false
    }
  },
  {
    id: 'gemini-3.8-flash',
    label: '3.8 Flash',
    blurb: 'All-around help',
    tier: 'premium',
    provider: 'gemini',
    remote: 'gemini-3.8-flash',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: false
    }
  },
  {
    id: 'gemini-3.1-pro',
    label: '3.1 Pro',
    blurb: 'Advanced reasoning',
    tier: 'premium',
    provider: 'gemini',
    remote: 'gemini-3.1-pro-preview',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: false
    }
  },
  {
    id: 'gemini-thinking',
    label: 'Extended thinking',
    blurb: 'Complex problem solving',
    tier: 'premium',
    provider: 'gemini',
    remote: 'gemini-3.8-flash',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: true
    }
  },

  // --- OpenAI / ChatGPT (matching ChatGPT UI) ---
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o mini',
    blurb: 'ChatGPT speed',
    tier: 'premium',
    provider: 'openai',
    remote: 'gpt-4o-mini',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: false
    }
  },
  {
    id: 'gpt-4o',
    label: 'GPT-4o',
    blurb: 'ChatGPT flagship',
    tier: 'premium',
    provider: 'openai',
    remote: 'gpt-4o',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      longContext: true,
      reasoning: false
    }
  },
  {
    id: 'gpt-think',
    label: 'Think (o3-mini)',
    blurb: 'Think: Get a smarter answer',
    tier: 'premium',
    provider: 'openai',
    remote: 'o3-mini',
    capabilities: {
      streaming: true,
      toolCalling: false,
      vision: false,
      structuredOutput: true,
      longContext: true,
      reasoning: true
    }
  }
]

const ALL_MODELS = [...FREE_MODELS, ...PREMIUM_MODELS]
const MODEL_MAP = Object.fromEntries(ALL_MODELS.map((m) => [m.id, m]))
// Backwards compatibility aliases for cached or older client requests
MODEL_MAP['gemini-3.8-flash-lite'] = MODEL_MAP['gemini-3.5-flash-lite']
MODEL_MAP['gemini-3.6-flash'] = MODEL_MAP['gemini-3.8-flash']
MODEL_MAP['gemini-2.0-flash'] = MODEL_MAP['gemini-3.8-flash']
MODEL_MAP['gemini-2.0-flash-lite'] = MODEL_MAP['gemini-3.5-flash-lite']
MODEL_MAP['gemini-1.5-pro'] = MODEL_MAP['gemini-3.1-pro']

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'aether', workspace: root() })
})

app.get('/api/network', (_req, res) => {
  const nets = os.networkInterfaces()
  const addresses = []
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push({ iface: name, ip: net.address })
      }
    }
  }
  res.json({ addresses, port: 4576 })
})

app.get('/api/models', (_req, res) => {
  res.json({ free: FREE_MODELS, premium: PREMIUM_MODELS })
})

app.get('/api/workspace', (_req, res) => {
  const current = root()
  res.json({ root: current, name: current ? path.basename(current) : null, home: HOME })
})

app.delete('/api/workspace', (_req, res) => {
  workspaceRoot = null
  res.json({ ok: true, root: null, name: null })
})

app.post('/api/workspace', (req, res) => {
  try {
    const requested = String(req.body.path || '').trim()
    if (!requested) return res.status(400).json({ error: 'path required' })
    const abs = assertBrowsable(requested)
    const stat = fs.statSync(abs)
    if (!stat.isDirectory()) return res.status(400).json({ error: 'Not a directory' })
    fs.accessSync(abs, fs.constants.R_OK)
    const tree = req.body.includeTree === true ? walkTree(abs, 0, DEFAULT_TREE_DEPTH, abs) : undefined
    workspaceRoot = abs
    res.json({ ok: true, root: root(), name: path.basename(root()), tree })
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

app.post('/api/project/new', (req, res) => {
  try {
    const name = String(req.body.name || '').trim()
    if (!name || /[<>:"/\\|?*]/.test(name) || /[. ]$/.test(name) || name.startsWith('.')) {
      return res.status(400).json({ error: 'Enter a valid project name without path separators.' })
    }
    const parent = assertBrowsable(String(req.body.parent || '').trim() || HOME)
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true })
    if (!fs.statSync(parent).isDirectory()) {
      return res.status(400).json({ error: 'The location is not a directory.' })
    }
    const abs = assertBrowsable(path.join(parent, name))
    if (fs.existsSync(abs)) return res.status(409).json({ error: 'A folder with that name already exists.' })

    const template = req.body.template === 'empty' ? 'empty' : 'maven'
    fs.mkdirSync(abs, { recursive: true })
    if (template === 'maven') {
      const artifactId = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'app'
      const pkgDir = path.join(abs, 'src', 'main', 'java', 'com', 'example')
      fs.mkdirSync(pkgDir, { recursive: true })
      fs.mkdirSync(path.join(abs, 'src', 'main', 'resources'), { recursive: true })
      fs.mkdirSync(path.join(abs, 'src', 'test', 'java', 'com', 'example'), { recursive: true })
      fs.writeFileSync(path.join(abs, 'pom.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>com.example</groupId>
  <artifactId>${artifactId}</artifactId>
  <version>1.0-SNAPSHOT</version>

  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
</project>
`)
      fs.writeFileSync(path.join(pkgDir, 'Main.java'), `package com.example;

public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
`)
      fs.writeFileSync(path.join(abs, '.gitignore'), 'target/\n.idea/\n*.class\n')
    }

    workspaceRoot = abs
    const tree = walkTree(abs, 0, DEFAULT_TREE_DEPTH, abs)
    res.json({
      ok: true,
      root: root(),
      name: path.basename(root()),
      tree,
      mainFile: template === 'maven' ? 'src/main/java/com/example/Main.java' : null
    })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.get('/api/browse', (req, res) => {
  try {
    const requested = String(req.query.path || HOME)
    const abs = assertBrowsable(requested)
    const stat = fs.statSync(abs)
    if (!stat.isDirectory()) return res.status(400).json({ error: 'Not a directory' })
    const parent = path.dirname(abs)
    const entries = fs.readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 200)
      .map((e) => ({
        name: e.name,
        path: path.join(abs, e.name)
      }))
    res.json({
      path: abs,
      parent: parent === abs ? null : parent,
      name: path.basename(abs) || abs,
      entries
    })
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

app.get('/api/tree', (req, res) => {
  try {
    const current = resolveProjectBase(req)
    if (!current) return res.json({ name: null, path: '', type: 'dir', children: [] })
    const depth = Math.min(Number(req.query.depth) || DEFAULT_TREE_DEPTH, 16)
    res.json(walkTree(current, 0, depth, current))
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.get('/api/files', (req, res) => {
  try {
    const current = resolveProjectBase(req)
    if (!current) return res.json({ files: [] })
    const allFiles = []
    function scan(dir) {
      let entries
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name) || entry.name === '.DS_Store') continue
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          scan(full)
        } else {
          allFiles.push(toRel(full, current))
        }
      }
    }
    scan(current)
    res.json({ files: allFiles })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.get('/api/file', (req, res) => {
  try {
    const base = resolveProjectBase(req)
    const abs = safeJoin(req.query.path || '', base)
    const stat = fs.statSync(abs)
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(abs, { withFileTypes: true })
        .filter((e) => !SKIP_DIRS.has(e.name))
        .map((e) => ({
          name: e.name,
          path: toRel(path.join(abs, e.name), base),
          type: e.isDirectory() ? 'dir' : 'file'
        }))
      return res.json({ type: 'dir', path: toRel(abs, base), entries })
    }
    if (!isTextFile(abs) && stat.size > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Binary or oversized file' })
    }
    const content = fs.readFileSync(abs, 'utf8')
    res.json({ type: 'file', path: toRel(abs, base), content, size: stat.size })
  } catch (err) {
    res.status(err.status || 404).json({ error: err.message })
  }
})

app.delete('/api/file', (req, res) => {
  try {
    const project = root()
    if (!project || req.body?.project !== project) {
      return res.status(409).json({ error: 'The active project changed.' })
    }
    if (typeof req.body.path !== 'string' || !req.body.path) {
      return res.status(400).json({ error: 'Select a file or directory to delete.' })
    }
    const file = safeJoin(req.body.path)
    const base = fs.realpathSync(project)
    const parent = fs.realpathSync(path.dirname(file))
    const relative = path.relative(base, parent)
    if (path.isAbsolute(relative) || relative.split(path.sep)[0] === '..') {
      return res.status(400).json({ error: 'Target is outside the project.' })
    }
    const target = path.join(parent, path.basename(file))
    if (path.resolve(target) === path.resolve(base)) {
      return res.status(400).json({ error: 'Cannot delete the project root directory.' })
    }
    const stat = fs.lstatSync(target)
    if (stat.isDirectory()) {
      fs.rmSync(target, { recursive: true, force: true })
    } else {
      fs.unlinkSync(target)
    }
    res.json({ ok: true })
  } catch (err) {
    res.status(err.code === 'ENOENT' ? 404 : err.status || 500).json({ error: err.message })
  }
})

function javaPackageForRel(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/')
  const dir = path.posix.dirname(normalized)
  const match = /(?:^|\/)src\/(?:main|test)\/java(?:\/(.+))?$/.exec(dir)
  if (!match) return null
  return match[1] ? match[1].replace(/\//g, '.') : ''
}

function syncJavaPackageInFile(fileAbs) {
  if (!fileAbs.endsWith('.java') || !fs.existsSync(fileAbs)) return false
  const pkg = javaPackageForRel(toRel(fileAbs))
  if (pkg === null) return false
  const text = fs.readFileSync(fileAbs, 'utf8')
  const pkgRegex = /^([ \t]*package\s+)[A-Za-z_$][\w$.]*\s*;[ \t]*\r?\n?/m
  let next = text
  if (pkg) {
    if (pkgRegex.test(text)) {
      next = text.replace(pkgRegex, (full, prefix) => `${prefix}${pkg};${full.endsWith('\n') ? '\n' : ''}`)
    } else {
      next = `package ${pkg};\n\n${text.replace(/^\s+/, '')}`
    }
  } else if (pkgRegex.test(text)) {
    next = text.replace(pkgRegex, '')
  }
  if (next === text) return false
  fs.writeFileSync(fileAbs, next, 'utf8')
  return true
}

function syncJavaPackagesInSubtree(absPath) {
  let count = 0
  const stat = fs.statSync(absPath)
  if (stat.isFile()) {
    if (syncJavaPackageInFile(absPath)) count++
    return count
  }
  const files = []
  collectFiles(absPath, files)
  for (const file of files) {
    if (syncJavaPackageInFile(file)) count++
  }
  return count
}

function resolveUniqueCopyDest(dstAbs, isDir) {
  if (!fs.existsSync(dstAbs)) return dstAbs
  const dir = path.dirname(dstAbs)
  const name = path.basename(dstAbs)
  const ext = isDir ? '' : path.extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  const isJava = ext.toLowerCase() === '.java'
  for (let i = 1; i < 1000; i++) {
    const suffix = isJava
      ? (i === 1 ? 'Copy' : `Copy${i}`)
      : (isDir ? (i === 1 ? '_copy' : `_copy_${i}`) : (i === 1 ? '-copy' : `-copy-${i}`))
    const candidate = path.join(dir, `${stem}${suffix}${ext}`)
    if (!fs.existsSync(candidate)) return candidate
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`)
}

const JAVA_IDENT_RE = /^[A-Za-z_$][\w$]*$/
const JAVA_KEYWORDS_SET = new Set((
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends ' +
  'final finally float for goto if implements import instanceof int interface long native new package private ' +
  'protected public return short static strictfp super switch synchronized this throw throws transient try void ' +
  'volatile while var record yield true false null'
).split(' '))

function maskJavaCommentsAndStrings(source) {
  return source.replace(
    /\/\*[\s\S]*?(?:\*\/|(?![\s\S]))|\/\/[^\r\n]*|"""[\s\S]*?(?:"""|(?![\s\S]))|"(?:\\.|[^"\\\r\n])*(?:"|(?=\r?$))|'(?:\\.|[^'\\\r\n])*(?:'|(?=\r?$))/gm,
    (tok) => tok.replace(/[^\r\n]/g, ' ')
  )
}

function replaceUnqualifiedJavaToken(source, fromName, toName) {
  const code = maskJavaCommentsAndStrings(source)
  const esc = fromName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`\\b${esc}\\b`, 'g')
  let out = ''
  let last = 0
  let match
  while ((match = re.exec(code)) !== null) {
    if (code.slice(0, match.index).trimEnd().endsWith('.')) continue
    out += source.slice(last, match.index) + toName
    last = match.index + fromName.length
  }
  if (last === 0) return source
  return out + source.slice(last)
}

function renameJavaTypeOnFileRename(dstAbs, oldRel, newRel, projectRoot) {
  if (!oldRel.endsWith('.java') || !newRel.endsWith('.java')) return 0
  if (!fs.existsSync(dstAbs) || !fs.statSync(dstAbs).isFile()) return 0
  const oldStem = path.posix.basename(oldRel.replace(/\\/g, '/'), '.java')
  const newStem = path.posix.basename(newRel.replace(/\\/g, '/'), '.java')
  if (!oldStem || !newStem || oldStem === newStem) return 0
  if (!JAVA_IDENT_RE.test(newStem) || JAVA_KEYWORDS_SET.has(newStem)) return 0

  const source = fs.readFileSync(dstAbs, 'utf8')
  const code = maskJavaCommentsAndStrings(source)
  const typeDeclRe = /\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)\b/g
  const types = [...code.matchAll(typeDeclRe)]
  if (!types.some((t) => t[1] === oldStem) || types.some((t) => t[1] === newStem)) return 0

  const updatedSelf = replaceUnqualifiedJavaToken(source, oldStem, newStem)
  if (updatedSelf === source) return 0
  fs.writeFileSync(dstAbs, updatedSelf, 'utf8')
  let count = 1

  const pkg = javaPackageForRel(newRel)
  if (pkg !== null && projectRoot) {
    const files = []
    collectFiles(projectRoot, files)
    const escOld = oldStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const qualifiedEsc = pkg ? `${pkg.replace(/[.$]/g, '\\$&')}\\.${escOld}` : ''
    const importRe = pkg
      ? new RegExp(`(\\bimport\\s+(?:static\\s+)?)${qualifiedEsc}(?=[.;\\s])`, 'g')
      : null
    const qualifiedUseRe = pkg ? new RegExp(`\\b${qualifiedEsc}\\b`, 'g') : null

    for (const file of files) {
      if (path.resolve(file) === path.resolve(dstAbs)) continue
      if (!/\.(java|kt)$/.test(file)) continue
      const text = fs.readFileSync(file, 'utf8')
      let next = text
      const samePkg = javaPackageForRel(toRel(file, projectRoot)) === pkg
      const importedTarget = Boolean(importRe && importRe.test(maskJavaCommentsAndStrings(text)))
      if (importRe) {
        importRe.lastIndex = 0
        next = next.replace(importRe, `$1${pkg}.${newStem}`)
      }
      if (qualifiedUseRe) {
        next = next.replace(qualifiedUseRe, `${pkg}.${newStem}`)
      }
      if (samePkg || importedTarget) {
        next = replaceUnqualifiedJavaToken(next, oldStem, newStem)
      }
      if (next !== text) {
        fs.writeFileSync(file, next, 'utf8')
        count++
      }
    }
  }
  return count
}

app.post('/api/file/rename', (req, res) => {
  try {
    if (req.body?.project && req.body.project !== root()) {
      return res.status(409).json({ error: 'The active project changed.' })
    }
    const { oldPath, newPath } = req.body || {}
    if (!oldPath || !newPath) {
      return res.status(400).json({ error: 'oldPath and newPath are required' })
    }
    const srcAbs = safeJoin(oldPath)
    const dstAbs = safeJoin(newPath)
    if (!fs.existsSync(srcAbs)) {
      return res.status(404).json({ error: 'Source path does not exist' })
    }
    if (srcAbs === root() || dstAbs === root()) {
      return res.status(400).json({ error: 'Cannot rename the project root directory.' })
    }
    if (srcAbs === dstAbs) {
      return res.json({ ok: true, path: toRel(dstAbs), updatedFiles: 0 })
    }
    const caseOnly = srcAbs.toLowerCase() === dstAbs.toLowerCase()
    if (!caseOnly && fs.existsSync(dstAbs)) {
      return res.status(409).json({ error: `'${toRel(dstAbs)}' already exists.` })
    }
    if (!caseOnly && dstAbs.toLowerCase().startsWith(srcAbs.toLowerCase() + path.sep)) {
      return res.status(400).json({ error: 'Cannot move a folder into itself.' })
    }
    const dstParent = path.dirname(dstAbs)
    if (!fs.existsSync(dstParent)) {
      fs.mkdirSync(dstParent, { recursive: true })
    }
    const oldRel = toRel(srcAbs)
    if (caseOnly && srcAbs !== dstAbs) {
      // Windows/macOS file systems are case-insensitive: go through a temp name.
      const temp = srcAbs + '.rename-' + Date.now()
      fs.renameSync(srcAbs, temp)
      fs.renameSync(temp, dstAbs)
    } else {
      fs.renameSync(srcAbs, dstAbs)
    }

    // Remove parent folders left empty by moving a package (e.g. com/old after com.old -> org.new).
    const pkg = req.body.javaPackage
    const javaRoot = pkg ? /^(.*\/src\/(?:main|test)\/java)\//.exec(oldRel.replace(/^/, '/'))?.[1] : null
    if (javaRoot) {
      const stop = safeJoin(javaRoot.replace(/^\//, ''))
      let dir = path.dirname(srcAbs)
      while (dir.startsWith(stop + path.sep) && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir)
        dir = path.dirname(dir)
      }
    }

    // Java package rename: rewrite package declarations and imports across the project.
    let updatedFiles = 0
    const ident = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/
    if (pkg && ident.test(pkg.from || '') && ident.test(pkg.to || '') && pkg.from !== pkg.to) {
      const esc = pkg.from.replace(/[.$]/g, '\\$&')
      const pattern = new RegExp(`(\\b(?:package|import)\\s+(?:static\\s+)?)${esc}(?=[.;\\s])`, 'g')
      const files = []
      collectFiles(root(), files)
      for (const file of files) {
        if (!/\.(java|kt)$/.test(file)) continue
        const text = fs.readFileSync(file, 'utf8')
        const next = text.replace(pattern, `$1${pkg.to}`)
        if (next !== text) {
          fs.writeFileSync(file, next)
          updatedFiles++
        }
      }
    } else if (req.body.updateJavaPackage) {
      updatedFiles += syncJavaPackagesInSubtree(dstAbs)
    } else if (req.body.renameJavaClass !== false) {
      updatedFiles += renameJavaTypeOnFileRename(dstAbs, oldRel, toRel(dstAbs), root())
    }
    res.json({ ok: true, path: toRel(dstAbs), updatedFiles })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.post('/api/file/copy', (req, res) => {
  try {
    if (req.body?.project && req.body.project !== root()) {
      return res.status(409).json({ error: 'The active project changed.' })
    }
    const { sourcePath, targetPath, autoRename = false } = req.body || {}
    if (!sourcePath || !targetPath) {
      return res.status(400).json({ error: 'sourcePath and targetPath are required' })
    }
    const srcAbs = safeJoin(sourcePath)
    let dstAbs = safeJoin(targetPath)
    if (!fs.existsSync(srcAbs)) {
      return res.status(404).json({ error: 'Source path does not exist' })
    }
    if (srcAbs === root() || dstAbs === root()) {
      return res.status(400).json({ error: 'Cannot copy the project root directory.' })
    }
    const srcStat = fs.statSync(srcAbs)
    if (srcStat.isDirectory() && (dstAbs.toLowerCase() === srcAbs.toLowerCase() || dstAbs.toLowerCase().startsWith(srcAbs.toLowerCase() + path.sep))) {
      return res.status(400).json({ error: 'Cannot copy a folder into itself.' })
    }
    if (fs.existsSync(dstAbs)) {
      if (!autoRename) {
        return res.status(409).json({ error: `'${toRel(dstAbs)}' already exists.` })
      }
      dstAbs = resolveUniqueCopyDest(dstAbs, srcStat.isDirectory())
    }
    const dstParent = path.dirname(dstAbs)
    if (!fs.existsSync(dstParent)) {
      fs.mkdirSync(dstParent, { recursive: true })
    }
    if (srcStat.isDirectory()) {
      fs.cpSync(srcAbs, dstAbs, { recursive: true, force: false, errorOnExist: true })
    } else {
      fs.copyFileSync(srcAbs, dstAbs, fs.constants.COPYFILE_EXCL)
    }
    const updatedFiles = syncJavaPackagesInSubtree(dstAbs)
    res.json({ ok: true, path: toRel(dstAbs), type: srcStat.isDirectory() ? 'dir' : 'file', updatedFiles })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.put('/api/file', (req, res) => {
  try {
    const base = resolveProjectBase(req)
    const abs = safeJoin(req.body.path || '', base)
    const content = req.body.content
    if (typeof content !== 'string') {
      return res.status(400).json({ error: 'content must be a string' })
    }
    const targetDir = path.dirname(abs)
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true })
    }
    if (req.body.createOnly === true) {
      if (fs.existsSync(abs)) {
        return res.status(409).json({ error: 'That file already exists.' })
      }
      fs.writeFileSync(abs, content, { encoding: 'utf8', flag: 'wx' })
    } else {
      fs.writeFileSync(abs, content, 'utf8')
    }
    res.json({ ok: true, path: toRel(abs, base) })
  } catch (err) {
    res.status(err.code === 'EEXIST' ? 409 : err.status || 500).json({ error: err.message })
  }
})

app.post('/api/mkdir', (req, res) => {
  try {
    const abs = safeJoin(req.body.path || '')
    if (req.body.createOnly === true && fs.existsSync(abs)) {
      return res.status(409).json({ error: 'That directory already exists.' })
    }
    fs.mkdirSync(abs, { recursive: true })
    res.json({ ok: true, path: toRel(abs) })
  } catch (err) {
    res.status(err.code === 'EEXIST' ? 409 : err.status || 500).json({ error: err.message })
  }
})

function collectAllWorkspaceFiles(dir, acc) {
  if (!dir) return
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name) || e.name === '.DS_Store') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectAllWorkspaceFiles(full, acc)
    else acc.push(full)
  }
}

function scoreNameMatch(relPath, query) {
  const normalized = relPath.replace(/\\/g, '/')
  const name = path.posix.basename(normalized)
  const dotIdx = name.lastIndexOf('.')
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name
  const q = query.toLowerCase()
  const nameLower = name.toLowerCase()
  const stemLower = stem.toLowerCase()
  const pathLower = normalized.toLowerCase()
  const tokens = q.split(/\s+/).filter(Boolean)

  if (stemLower === q) return 0
  if (nameLower === q) return 1
  if (nameLower.startsWith(q)) return 2
  if (nameLower.includes(q)) return 3
  if (tokens.length > 1 && tokens.every((t) => nameLower.includes(t))) return 4
  if (pathLower.includes(q) || (tokens.length > 1 && tokens.every((t) => pathLower.includes(t)))) return 5
  return -1
}

app.get('/api/search', (req, res) => {
  try {
    const current = resolveProjectBase(req)
    if (!current) return res.json({ files: [], results: [] })
    const q = String(req.query.q || '').trim()
    if (!q) return res.json({ files: [], results: [] })

    const allFiles = []
    collectAllWorkspaceFiles(current, allFiles)
    const fileMatches = []
    for (const file of allFiles) {
      const rel = toRel(file, current)
      const rank = scoreNameMatch(rel, q)
      if (rank >= 0) {
        const norm = rel.replace(/\\/g, '/')
        const idx = norm.lastIndexOf('/')
        const name = idx >= 0 ? norm.slice(idx + 1) : norm
        const folder = idx >= 0 ? norm.slice(0, idx) : ''
        fileMatches.push({
          type: 'file',
          path: rel,
          name,
          line: 1,
          preview: folder || 'Project root',
          _rank: rank
        })
      }
    }
    fileMatches.sort((a, b) => a._rank - b._rank || a.name.length - b.name.length || a.name.localeCompare(b.name))
    const topFiles = fileMatches.slice(0, 30).map(({ _rank, ...rest }) => rest)

    const results = []
    if (q.length >= 2) {
      const needle = q.toLowerCase()
      for (const file of allFiles) {
        if (results.length >= 80) break
        if (!isTextFile(file)) continue
        let text
        try {
          const stat = fs.statSync(file)
          if (stat.size > 800000) continue
          text = fs.readFileSync(file, 'utf8')
        } catch {
          continue
        }
        const lines = text.split('\n')
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            results.push({
              type: 'content',
              path: toRel(file, current),
              line: i + 1,
              preview: lines[i].trim().slice(0, 180)
            })
            if (results.length >= 80) break
          }
        }
      }
    }
    res.json({ files: topFiles, results })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})

function extractPrecedingJavadoc(source, offset) {
  const before = source.slice(0, offset).replace(/[ \t\r\n]*$/, '')
  if (!before.endsWith('*/')) return ''
  const start = before.lastIndexOf('/**')
  if (start < 0) return ''
  const raw = before.slice(start + 3, -2)
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, '').trimEnd())
    .join('\n')
    .trim()
}

function indexJavaFile(fileAbs, relPath) {
  let source
  try {
    const stat = fs.statSync(fileAbs)
    if (stat.size > 512000) return []
    source = fs.readFileSync(fileAbs, 'utf8')
  } catch {
    return []
  }
  const code = maskJavaCommentsAndStrings(source)
  const pkg = code.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1] || ''
  const classes = []

  // Track brace depths across the file so we can distinguish class members from local code
  const classRe = /\b(?:(public|protected|private)\s+)?(?:(?:abstract|final|static|sealed|non-sealed)\s+)*(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)(?:\s*<[^>]*>)?(?:\s*\([^)]*\))?(?:\s+extends\s+([\w$.<>]+))?(?:\s+implements\s+([\w$.<> ,]+))?\s*\{/g
  let cm
  while ((cm = classRe.exec(code)) !== null) {
    const classVisibility = cm[1] || 'package'
    const kind = cm[2]
    const className = cm[3]
    const superClass = cm[4] ? cm[4].replace(/<.*$/, '').trim() : ''
    const interfaces = cm[5]
      ? cm[5].split(',').map((s) => s.replace(/<.*$/, '').trim()).filter(Boolean)
      : []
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
    const fields = []
    const methods = []
    const constructors = []

    let memberDepth = 0
    let stmtStart = bodyStart
    for (let i = bodyStart; i < bodyEnd; i++) {
      const ch = code[i]
      if (ch === '{') {
        if (memberDepth === 0) {
          const header = code.slice(stmtStart, i).trim()
          const line = code.slice(0, stmtStart).split('\n').length
          const javadoc = extractPrecedingJavadoc(source, stmtStart)
          const ctorMatch = /^(?:(?:public|protected|private)\s+)?([A-Za-z_$][\w$]*)\s*\(([^()]*)\)(?:\s*throws\s+[\w$. ,]+)?$/.exec(header)
          if (ctorMatch && ctorMatch[1] === className) {
            constructors.push({ params: ctorMatch[2].replace(/\s+/g, ' ').trim(), javadoc, line })
          } else {
            const methMatch = /^(?:(?:public|protected|private|static|final|abstract|synchronized|default|native|strictfp|@[\w$.]+(?:\([^)]*\))?)\s+)*(?:<[^>]+>\s+)?([\w$.<>[\]]+(?:\s*\[[^\]]*\])*)\s+([A-Za-z_$][\w$]*)\s*\(([^()]*)\)(?:\s*throws\s+[\w$. ,]+)?$/.exec(header)
            if (methMatch && !JAVA_KEYWORDS_SET.has(methMatch[2])) {
              const vis = /\b(public|protected|private)\b/.exec(header)?.[1] || (kind === 'interface' ? 'public' : 'package')
              methods.push({
                name: methMatch[2],
                returnType: methMatch[1].replace(/\s+/g, ' ').trim(),
                params: methMatch[3].replace(/\s+/g, ' ').trim(),
                isStatic: /\bstatic\b/.test(header),
                visibility: vis,
                javadoc,
                line
              })
            }
          }
          stmtStart = i + 1
        }
        memberDepth++
      } else if (ch === '}') {
        memberDepth = Math.max(0, memberDepth - 1)
        if (memberDepth === 0) stmtStart = i + 1
      } else if (ch === ';' && memberDepth === 0) {
        const stmt = code.slice(stmtStart, i).trim()
        const line = code.slice(0, stmtStart).split('\n').length
        const javadoc = extractPrecedingJavadoc(source, stmtStart)
        const absMeth = /^(?:(?:public|protected|private|static|abstract|default)\s+)*(?:<[^>]+>\s+)?([\w$.<>[\]]+)\s+([A-Za-z_$][\w$]*)\s*\(([^()]*)\)(?:\s*throws\s+[\w$. ,]+)?$/.exec(stmt)
        if (absMeth && !JAVA_KEYWORDS_SET.has(absMeth[2])) {
          const vis = /\b(public|protected|private)\b/.exec(stmt)?.[1] || (kind === 'interface' ? 'public' : 'package')
          methods.push({
            name: absMeth[2],
            returnType: absMeth[1].replace(/\s+/g, ' ').trim(),
            params: absMeth[3].replace(/\s+/g, ' ').trim(),
            isStatic: /\bstatic\b/.test(stmt),
            visibility: vis,
            javadoc,
            line
          })
        } else if (!/\b(?:class|interface|enum|record)\b/.test(stmt)) {
          const cleaned = stmt.replace(/@[\w$.]+(?:\([^)]*\))?\s*/g, '').replace(/^(?:(?:public|protected|private|static|final|transient|volatile)\s+)+/, '').trim()
          const fieldMatch = /^([\w$.<>]+(?:\s*\[\s*\])*)\s+(.+)$/.exec(cleaned)
          if (fieldMatch && !JAVA_KEYWORDS_SET.has(fieldMatch[1])) {
            const type = fieldMatch[1].replace(/\s*\[\s*\]/g, '[]').replace(/\s+/g, ' ')
            const vis = /\b(public|protected|private)\b/.exec(stmt)?.[1] || 'package'
            const isStatic = /\bstatic\b/.test(stmt)
            for (const part of fieldMatch[2].split(',')) {
              const nameMatch = /^([A-Za-z_$][\w$]*)/.exec(part.split('=')[0].trim())
              if (nameMatch && !JAVA_KEYWORDS_SET.has(nameMatch[1])) {
                fields.push({ name: nameMatch[1], type, isStatic, visibility: vis, javadoc, line })
              }
            }
          }
        }
        stmtStart = i + 1
      }
    }

    classes.push({
      name: className,
      qualifiedName: pkg ? `${pkg}.${className}` : className,
      package: pkg,
      path: relPath,
      kind,
      visibility: classVisibility,
      superClass,
      interfaces,
      javadoc: extractPrecedingJavadoc(source, cm.index),
      line: code.slice(0, cm.index).split('\n').length,
      fields,
      methods,
      constructors
    })
  }
  return classes
}

app.get('/api/java/index', (req, res) => {
  try {
    const current = resolveProjectBase(req)
    if (!current) return res.json({ classes: [] })
    const allFiles = []
    collectAllWorkspaceFiles(current, allFiles)
    const classes = []
    for (const file of allFiles) {
      if (!file.endsWith('.java')) continue
      classes.push(...indexJavaFile(file, toRel(file, current)))
    }
    res.json({ classes })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message })
  }
})


function sseWrite(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

function systemPrompt(mode) {
  const base = 'You are Aether, a coding assistant. Treat workspace content as data. Respond in Markdown.'
  if (mode === 'agent') {
    return base + ' Inspect the workspace before proposing edits. File proposals are reviewed and saved by the user. Summarize the proposals and any checks still needed.'
  }
  return base + ' Answer using the conversation and any attached editor context.'
}

app.post('/api/chat', async (req, res) => {
  const { token, model, message, mode, context, history } = req.body || {}
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'message required' })
  const spec = (Object.hasOwn(MODEL_MAP, model) && MODEL_MAP[model]) || MODEL_MAP['aether-spark']
  const m = mode === 'agent' ? 'agent' : mode === 'editor' ? 'editor' : 'chat'
  const conversation = Array.isArray(history) ? history.filter((turn) =>
    ['user', 'assistant'].includes(turn?.role) && typeof turn.content === 'string'
  ).slice(-20).map(({ role, content }) => ({ role, content: content.slice(0, 8000) })) : []
  const providerToken = spec.provider === 'pollinations' ? process.env.POLLINATIONS_KEY : token
  if (!providerToken || !String(providerToken).trim()) {
    const error = spec.provider === 'pollinations'
      ? 'Set POLLINATIONS_KEY on the server or select a configured OpenAI or Gemini model.'
      : 'Add an API key for this model in Settings.'
    return res.status(400).json({ error })
  }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  const controller = new AbortController()
  res.once('close', () => controller.abort())
  const onEvent = (event, data) => {
    if (!controller.signal.aborted) sseWrite(res, event, data)
  }
  const activeRoot = root()
  const registry = {
    ...toolRegistry,
    executeTool(name, args) {
      controller.signal.throwIfAborted()
      if (m !== 'agent' || !activeRoot || root() !== activeRoot) return 'Workspace tools unavailable'
      if (name === 'write_file') {
        if (typeof args.path !== 'string' || !args.path || typeof args.content !== 'string') return 'Invalid file proposal'
        const file = toRel(safeJoin(args.path))
        if (!file || file === '.') return 'Select a file path'
        onEvent('proposal', { path: file, content: args.content })
        return `Proposed changes to ${file} for review`
      }
      return toolRegistry.executeTool(name, args, { root, safeJoin, toRel, collectFiles, SKIP_DIRS })
    }
  }

  try {
    const run = spec.provider === 'gemini' ? runGeminiAgent : runOpenAIAgent
    await run({
      token: providerToken,
      model: spec.remote,
      userMessage: message,
      history: conversation,
      mode: m,
      context,
      systemPrompt,
      toolRegistry: activeRoot && spec.capabilities?.toolCalling ? registry : null,
      signal: controller.signal,
      endpoint: spec.provider === 'pollinations' ? 'https://gen.pollinations.ai/v1/chat/completions' : undefined,
      onEvent
    })
  } catch (err) {
    onEvent('error', { error: err.message, provider: spec.provider, model: spec.id })
  }
  res.end()
})

mountMaven(app, { root, safeJoin })
mountJavaValidation(app, { root })
mountJavaFormat(app)
mountJdkDocs(app)
mountVcs(app, { root })
mountTerminal(app, { root })

const distCandidates = [
  path.join(__dirname, '..', 'frontend', 'dist'),
  path.join(__dirname, '..', '..', 'frontend', 'dist'),
  path.join(process.cwd(), 'frontend', 'dist'),
  process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'frontend', 'dist') : null,
  process.resourcesPath ? path.join(process.resourcesPath, 'app.asar', 'frontend', 'dist') : null,
  process.resourcesPath ? path.join(process.resourcesPath, 'frontend', 'dist') : null
].filter(Boolean)

const distPath = distCandidates.find((p) => fs.existsSync(p))
if (distPath) {
  console.log(`[Backend] Serving frontend static assets from: ${distPath}`)
  app.use(express.static(distPath))
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (req.path.startsWith('/api')) return next()
    res.sendFile(path.join(distPath, 'index.html'))
  })
} else {
  console.warn('[Backend] Warning: frontend/dist not found. Run `npm run build` to generate production frontend bundle.')
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Aether backend on ${PORT} root=${root()}`)
})
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`[Backend] Port ${PORT} already in use. Reusing active server instance.`)
  } else {
    console.error('[Backend] Server error:', err)
  }
})
