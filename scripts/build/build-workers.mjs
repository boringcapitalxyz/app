import { build } from 'esbuild'
import { mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const rootDir = process.cwd()
const outputDir = resolve(rootDir, '.output', 'workers')

const targets = [
  {
    entry: resolve(rootDir, 'scripts', 'orders', 'status-worker.ts'),
    outfile: resolve(outputDir, 'orders-status-worker.mjs'),
  },
  {
    entry: resolve(rootDir, 'scripts', 'orders', 'ledger-catchup-worker.ts'),
    outfile: resolve(outputDir, 'orders-ledger-catchup-worker.mjs'),
  },
]

async function bundleWorker(target) {
  mkdirSync(dirname(target.outfile), { recursive: true })
  await build({
    entryPoints: [target.entry],
    outfile: target.outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    tsconfig: resolve(rootDir, 'tsconfig.json'),
    logLevel: 'info',
    // Worker bundles include CJS deps (for example `pg`) that resolve
    // some builtins via dynamic require; provide require in ESM runtime.
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    external: ['pg-native'],
    legalComments: 'none',
    minify: false,
    sourcemap: false,
  })

  const stat = statSync(target.outfile)
  if (stat.size <= 0) {
    throw new Error(`Worker bundle is empty: ${target.outfile}`)
  }
}

for (const target of targets) {
  await bundleWorker(target)
}

console.log('Bundled worker runtime artifacts into .output/workers')
