import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

type ExtensionSpec = {
  id: string
  label: string
}

const EXTENSIONS: Array<ExtensionSpec> = [
  { id: 'nkbihfbeogaeaoehlefnkodbefgpgknn', label: 'MetaMask' },
  { id: 'bfnaelmomeimhlpmgjnjophhpkkoljpa', label: 'Phantom' },
  { id: 'pcndjhkinnkaohffealmlmhaepkpmgkb', label: 'Meteor' },
]

function repoRoot(): string {
  return process.cwd()
}

function crxDownloadUrl(extensionId: string): string {
  const prodversion = (process.env.E2E_CHROME_PRODVERSION ?? '120.0.0.0').trim()
  const x = encodeURIComponent(`id=${extensionId}&installsource=ondemand&uc`)
  return `https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prodversion=${encodeURIComponent(
    prodversion,
  )}&x=${x}`
}

function sliceCrxToZip(crx: Buffer): Buffer {
  if (crx.length < 16) throw new Error('CRX too small')
  const magic = crx.subarray(0, 4).toString('ascii')
  if (magic !== 'Cr24') throw new Error(`Unexpected CRX magic: ${magic}`)

  const version = crx.readUInt32LE(4)
  if (version === 2) {
    const publicKeyLength = crx.readUInt32LE(8)
    const signatureLength = crx.readUInt32LE(12)
    const zipStart = 16 + publicKeyLength + signatureLength
    return crx.subarray(zipStart)
  }

  if (version === 3) {
    const headerSize = crx.readUInt32LE(8)
    const zipStart = 12 + headerSize
    return crx.subarray(zipStart)
  }

  throw new Error(`Unsupported CRX version: ${version}`)
}

async function runUnzip(zipPath: string, outDir: string) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('unzip', ['-q', zipPath, '-d', outDir], {
      stdio: 'inherit',
    })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`unzip exited with code ${code}`))
    })
  })
}

function rmrf(target: string) {
  fs.rmSync(target, { recursive: true, force: true })
}

async function downloadAndUnpackExtension(spec: ExtensionSpec) {
  const root = repoRoot()
  const destDir = path.join(root, 'playwright', 'extensions', spec.id)
  const cacheDir = path.join(root, 'playwright', 'extensions', '.cache')

  fs.mkdirSync(cacheDir, { recursive: true })

  const crxPath = path.join(cacheDir, `${spec.id}.crx`)
  const zipPath = path.join(cacheDir, `${spec.id}.zip`)

  const url = crxDownloadUrl(spec.id)
  console.log(`[e2e-mainnet] downloading ${spec.label} (${spec.id})`)
  console.log(`  ${url}`)

  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}): ${spec.label}`)
  }

  const ab = await res.arrayBuffer()
  fs.writeFileSync(crxPath, new Uint8Array(ab))

  const crx = fs.readFileSync(crxPath)
  const zip = sliceCrxToZip(crx)

  // Best-effort: ensure we start at a ZIP local file header.
  const pk = zip.indexOf(Buffer.from('PK\x03\x04', 'binary'))
  const zipPayload = pk > 0 ? zip.subarray(pk) : zip

  fs.writeFileSync(zipPath, zipPayload)

  rmrf(destDir)
  fs.mkdirSync(destDir, { recursive: true })
  await runUnzip(zipPath, destDir)

  const manifestPath = path.join(destDir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `Unpacked extension missing manifest.json (${spec.label}): ${manifestPath}`,
    )
  }

  console.log(`[e2e-mainnet] unpacked ${spec.label} -> ${destDir}`)
}

async function main() {
  for (const spec of EXTENSIONS) {
    try {
      await downloadAndUnpackExtension(spec)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[e2e-mainnet] failed: ${spec.label}: ${msg}`)
      process.exitCode = 1
      break
    }
  }

  if (process.exitCode) return

  console.log('')
  console.log('[e2e-mainnet] done.')
  console.log(
    'The mainnet Playwright config will auto-detect extensions in `playwright/extensions/<extensionId>`.',
  )
}

void main()
