// Orchestrates the coverage e2e run:
//   1. wipe state, seed stale rows (for cleanup-plugin coverage)
//   2. boot the built server under NODE_V8_COVERAGE and run the e2e suite
//   3. with COVERAGE_SLOW=1, do a second short pass with the default challenge
//      TTL so both sides of the env-override branch are observed
//   4. SIGTERM the server so V8 flushes its profile, then render the c8 report
//      (source-mapped back to server/**)
//
// Fast run (~10s):       node test/run-coverage.mjs
// Full 100% run (~60s):  COVERAGE_SLOW=1 node test/run-coverage.mjs
import { spawn } from 'node:child_process'
import { rmSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const tmp = resolve(root, 'coverage', 'tmp')

const run = (cmd, args, opts = {}) =>
  new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'inherit', ...opts })
    p.on('exit', (code) => res(code ?? 0))
    p.on('error', rej)
  })

const waitForServer = async () => {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch('http://localhost:3000/')
      if (r.status === 200) return true
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

/** Boot the server with the given extra env, run the suite, shut down cleanly. */
async function pass({ serverEnv = {}, testEnv = process.env }) {
  const server = spawn(process.execPath, ['test/server-runner.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, NODE_V8_COVERAGE: tmp, ...serverEnv }
  })

  if (!(await waitForServer())) {
    server.kill('SIGKILL')
    console.error('server did not start')
    process.exit(1)
  }

  // --test-force-exit: aborted SSE sockets can leave a lingering handle that
  // would otherwise keep the runner alive after all tests pass.
  const code = await run(
    process.execPath,
    ['--test', '--test-force-exit', 'test/e2e.test.mjs'],
    { env: testEnv }
  )

  // Grace period so server-side stream teardown (onClosed) runs for aborted
  // streams before we collect coverage, then SIGTERM so V8 flushes coverage.
  await new Promise((r) => setTimeout(r, 1500))
  const serverExit = new Promise((res) => server.on('exit', res))
  server.kill('SIGTERM')
  await serverExit

  return code
}

// 1) clean slate + seed
rmSync(resolve(root, '.data'), { recursive: true, force: true })
rmSync(resolve(root, 'coverage'), { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
await run(process.execPath, ['test/seed.mjs'])

let testCode = 0

if (process.env.COVERAGE_SLOW) {
  // Pass 1: short challenge TTL so the slow tests hit expiry + GC paths.
  testCode = await pass({ serverEnv: { CHALLENGE_TTL_MS: '5000' } })
  // Pass 2: default TTL (covers the other side of the env-override branch);
  // run only the fast tests — the slow ones need the short TTL.
  const fastEnv = { ...process.env }
  delete fastEnv.COVERAGE_SLOW
  testCode ||= await pass({ serverEnv: {}, testEnv: fastEnv })
} else {
  testCode = await pass({ serverEnv: {} })
}

// 2) render the report, mapped through the build's source maps to server/**
const reportCode = await run('npx', [
  'c8',
  'report',
  '--temp-directory', tmp,
  '--reporter', 'text',
  '--reporter', 'html',
  '--reporter', 'json-summary',
  '--src', 'server',
  '--include', 'server/**',
  '--all',
  '--exclude-after-remap'
])

process.exit(testCode || reportCode)
