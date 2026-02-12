import fs from 'node:fs'
import path from 'node:path'

const serverDir = path.resolve(process.cwd(), '.output', 'server')

if (!fs.existsSync(serverDir)) {
  throw new Error(`Expected server build output at ${serverDir}`)
}

const offenders = []

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(abs)
      continue
    }
    if (!entry.isFile() || !entry.name.endsWith('.mjs')) continue
    const text = fs.readFileSync(abs, 'utf8')
    const importsPolyfilledProcess = text.includes(
      'import { p as process$1 } from "./vite-plugin-node-polyfills.mjs"',
    )
    const usesHrtimeBigint = text.includes('process$1.hrtime.bigint()')
    const importsPolyfillLib = text.includes('vite-plugin-node-polyfills.mjs')
    const isPinoRuntimeFile =
      entry.name === 'pino.mjs' || entry.name === 'thread-stream.mjs'
    const polyfillInPinoRuntime = isPinoRuntimeFile && importsPolyfillLib

    if (
      (importsPolyfilledProcess && usesHrtimeBigint) ||
      polyfillInPinoRuntime
    ) {
      offenders.push(abs)
    }
  }
}

walk(serverDir)

if (offenders.length > 0) {
  const rel = offenders.map((f) => path.relative(process.cwd(), f)).join('\n')
  throw new Error(
    `Server bundle contains unsafe node-polyfill usage in pino runtime:\n${rel}`,
  )
}

console.log('OK: no server files depend on polyfilled process.hrtime.bigint')
