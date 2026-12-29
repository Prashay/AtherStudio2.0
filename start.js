const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const net = require('net')
const http = require('http')

const ROOT = __dirname
const BACKEND_DIR = path.join(ROOT, 'backend')
const FRONTEND_DIR = path.join(ROOT, 'frontend')
const PULSE_DIR = path.join(ROOT, 'pulse')

const isWin = process.platform === 'win32'
const npmCmd = isWin ? 'npm.cmd' : 'npm'

function runSetup(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    console.log(`[setup] Running ${cmd} ${args.join(' ')} in ${path.relative(ROOT, cwd) || '.'}...`)
    const child = spawn(cmd, args, { cwd, stdio: 'inherit', shell: isWin })
    child.once('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Command ${cmd} exited with code ${code}`))
    })
  })
}

function newestMtimeMs(targetPath) {
  try {
    const stat = fs.statSync(targetPath)
    if (!stat.isDirectory()) return stat.mtimeMs
    let newest = stat.mtimeMs
    for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue
      const mtime = newestMtimeMs(path.join(targetPath, entry.name))
      if (mtime > newest) newest = mtime
    }
    return newest
  } catch {
    return 0
  }
}

function isPulseBuildStale() {
  const distIndex = path.join(PULSE_DIR, 'dist', 'index.html')
  if (!fs.existsSync(distIndex)) return true
  const distMtime = fs.statSync(distIndex).mtimeMs
  const watchTargets = ['src', 'public', 'index.html', 'package.json', 'vite.config.ts']
  return watchTargets.some((rel) => newestMtimeMs(path.join(PULSE_DIR, rel)) > distMtime)
}

async function ensureInstalled(desktop) {
  const install = (directory) => runSetup(npmCmd, ['ci', '--no-audit', '--no-fund', '--fetch-retries=1', '--fetch-timeout=30000'], directory)
  const jobs = []
  if (!fs.existsSync(path.join(BACKEND_DIR, 'node_modules', 'express', 'package.json'))) jobs.push(install(BACKEND_DIR))
  if (!fs.existsSync(path.join(FRONTEND_DIR, 'node_modules', 'vite', 'package.json'))) jobs.push(install(FRONTEND_DIR))
  if (desktop && isPulseBuildStale()) {
    jobs.push((async () => {
      if (!fs.existsSync(path.join(PULSE_DIR, 'node_modules', 'vite', 'package.json'))) await install(PULSE_DIR)
      await runSetup(npmCmd, ['run', 'build'], PULSE_DIR)
    })())
  }
  const results = await Promise.allSettled(jobs)
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}

function checkPort(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', (error) => reject(new Error(`Port ${port} is unavailable (${error.code}). Set AETHER_FRONTEND_PORT and AETHER_BACKEND_PORT to free ports.`)))
    probe.listen(port, '0.0.0.0', () => probe.close(resolve))
  })
}

function waitForHttp(url, timeoutMs = 25000) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    function tryConnect() {
      let retryScheduled = false
      const retry = () => {
        if (retryScheduled) return
        retryScheduled = true
        if (Date.now() - start > timeoutMs) reject(new Error(`Timed out waiting for ${url}`))
        else setTimeout(tryConnect, 300)
      }
      const req = http.get(url, (res) => {
        res.resume()
        if (res.statusCode >= 200 && res.statusCode < 300) resolve()
        else retry()
      })
      req.once('error', retry)
      req.setTimeout(1200, () => req.destroy(new Error('Request timed out')))
    }
    tryConnect()
  })
}

async function main() {
  const frontendPort = Number(process.env.AETHER_FRONTEND_PORT || 4576)
  const backendPort = Number(process.env.AETHER_BACKEND_PORT || 3090)
  const noElectron = process.argv.includes('--no-electron') || process.argv.includes('--web') || process.env.AETHER_MODE === 'web'

  if (![frontendPort, backendPort].every((port) => Number.isInteger(port) && port > 0 && port <= 65535) || frontendPort === backendPort) {
    throw new Error('Set two different valid ports for AETHER_FRONTEND_PORT and AETHER_BACKEND_PORT.')
  }
  await Promise.all([checkPort(frontendPort), checkPort(backendPort)])
  let electronBin
  if (!noElectron) {
    try { electronBin = require('electron') } catch {}
    if (!electronBin || !fs.existsSync(electronBin)) {
      electronBin = null
      console.warn('[electron] Desktop runtime missing. Complete npm install, then run npm start again. Starting in the browser for now.')
    }
  }
  await ensureInstalled(Boolean(electronBin))

  console.log('\n==================================================')
  console.log('  🚀 Starting Aether Studio' + (electronBin ? ' (Electron Desktop)...' : ' (Web Mode)...'))
  console.log(`  • App (Frontend) : http://localhost:${frontendPort}`)
  console.log(`  • API (Backend)  : http://localhost:${backendPort}`)
  if (electronBin) {
    console.log('  • Desktop Shell  : Launching Electron window...')
  }
  console.log('==================================================\n')

  let electronProcess = null
  let isCleaningUp = false

  const backend = spawn(process.execPath, ['server.js'], {
    cwd: BACKEND_DIR,
    stdio: 'inherit',
    env: { ...process.env, PORT: String(backendPort) }
  })

  const backendFailed = new Promise((_, reject) => {
    backend.once('error', reject)
    backend.once('exit', (code) => reject(new Error(`Workspace backend exited before startup completed (code ${code}).`)))
  })
  try {
    await Promise.race([backendFailed, waitForHttp(`http://127.0.0.1:${backendPort}/api/workspace`, 10000)])
  } catch (error) {
    backend.kill()
    throw error
  }

  const frontend = spawn(npmCmd, ['run', 'dev'], {
    cwd: FRONTEND_DIR,
    env: { ...process.env, AETHER_BACKEND_PORT: String(backendPort), AETHER_FRONTEND_PORT: String(frontendPort) },
    stdio: 'inherit',
    shell: isWin
  })

  function cleanup(exitCode = 0) {
    if (isCleaningUp) return
    isCleaningUp = true
    console.log('\n[studio] Shutting down servers...')
    try {
      if (backend && !backend.killed) {
        if (isWin && backend.pid) {
          spawn('taskkill', ['/pid', String(backend.pid), '/T', '/F'])
        } else {
          backend.kill()
        }
      }
    } catch {}

    try {
      if (frontend && !frontend.killed) {
        if (isWin && frontend.pid) {
          spawn('taskkill', ['/pid', String(frontend.pid), '/T', '/F'])
        } else {
          frontend.kill()
        }
      }
    } catch {}

    try {
      if (electronProcess && !electronProcess.killed) {
        if (isWin && electronProcess.pid) {
          spawn('taskkill', ['/pid', String(electronProcess.pid), '/T', '/F'])
        } else {
          electronProcess.kill()
        }
      }
    } catch {}

    process.exit(exitCode)
  }

  process.on('SIGINT', () => cleanup())
  process.on('SIGTERM', () => cleanup())

  backend.on('close', (code) => {
    if (!isCleaningUp) {
      console.error(`[backend] Workspace server stopped (code ${code}). Restart Aether to continue.`)
      cleanup(1)
    }
  })

  frontend.on('close', (code) => {
    if (code !== 0 && code !== null && !isCleaningUp) {
      console.error(`[frontend] exited with code ${code}`)
    }
  })

  if (electronBin) {
    try {
      // Wait for frontend Vite dev server to be responsive
      await waitForHttp(`http://127.0.0.1:${frontendPort}/api/workspace`, 20000)
      console.log('[studio] Frontend server is ready. Launching Electron window...')

      const mainScript = path.join(ROOT, 'electron', 'main.cjs')
      const electronEnv = {
        ...process.env,
        VITE_DEV_SERVER_URL: `http://127.0.0.1:${frontendPort}`,
        AETHER_FRONTEND_PORT: String(frontendPort),
        AETHER_BACKEND_PORT: String(backendPort)
      }

      if (electronBin) {
        electronProcess = spawn(electronBin, [mainScript], {
          cwd: ROOT,
          stdio: 'inherit',
          env: electronEnv
        })

        let launchFailed = false
        electronProcess.on('error', (err) => {
          launchFailed = true
          console.warn(`[electron] Open http://localhost:${frontendPort} to continue in your browser.`)
          console.warn(`\n[electron] Notice: Could not launch Electron desktop process: ${err.message}`)
          if (isWin && (err.code === 'UNKNOWN' || String(err.message).includes('blocked'))) {
            console.warn('[electron] Note: On Windows with Smart App Control (SAC) enabled, unsigned dev binaries in node_modules may be blocked by Windows policy.')
            console.warn(`[electron] Ather Studio web application is active and accessible at: http://localhost:${frontendPort}`)
          }
        })

        electronProcess.on('close', (code) => {
          if (launchFailed || code !== 0) {
            console.warn(`[electron] Desktop exited before closing normally. Browser remains available at http://localhost:${frontendPort}.`)
            return
          }
          console.log('\n[electron] Electron window closed.')
          cleanup()
        })
      } else {
        console.warn('[electron] Electron binary not found in node_modules. Continuing in web mode at: http://localhost:' + frontendPort)
      }
    } catch (err) {
      console.warn(`[electron] Could not start Electron shell: ${err.message}`)
      console.warn(`[electron] Ather Studio web application is accessible at: http://localhost:${frontendPort}`)
    }
  }
}

main().catch((err) => {
  console.error('[error]', err)
  process.exit(1)
})
