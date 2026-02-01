import path from 'node:path'
import fs from 'node:fs'

export const METAMASK_EXTENSION_ID = 'nkbihfbeogaeaoehlefnkodbefgpgknn'
export const PHANTOM_EXTENSION_ID = 'bfnaelmomeimhlpmgjnjophhpkkoljpa'
export const METEOR_EXTENSION_ID = 'pcndjhkinnkaohffealmlmhaepkpmgkb'

export type WalletExtensionDirs = {
  metamaskDir?: string
  phantomDir?: string
  meteorDir?: string
}

function assertDirHasManifest(dir: string, label: string) {
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `${label} directory must contain manifest.json: ${manifestPath}`,
    )
  }
}

function defaultExtensionDir(extensionId: string): string {
  // If the user runs `pnpm e2e:mainnet:extensions:download`, we place unpacked
  // extensions in this path (gitignored).
  return path.resolve(process.cwd(), 'playwright', 'extensions', extensionId)
}

export function getWalletExtensionDirs(): WalletExtensionDirs {
  const runEvm = (process.env.E2E_RUN_EVM ?? '1').trim() === '1'
  const runSol = (process.env.E2E_RUN_SOL ?? '1').trim() === '1'
  const runNear = (process.env.E2E_RUN_NEAR ?? '0').trim() === '1'

  const dirs: WalletExtensionDirs = {}
  const missing: Array<string> = []

  if (runEvm) {
    const metamaskDir =
      process.env.E2E_EXT_METAMASK_DIR?.trim() ||
      (fs.existsSync(defaultExtensionDir(METAMASK_EXTENSION_ID))
        ? defaultExtensionDir(METAMASK_EXTENSION_ID)
        : '')
    if (!metamaskDir) missing.push('E2E_EXT_METAMASK_DIR')
    else {
      assertDirHasManifest(metamaskDir, 'MetaMask')
      dirs.metamaskDir = metamaskDir
    }
  }

  if (runSol) {
    const phantomDir =
      process.env.E2E_EXT_PHANTOM_DIR?.trim() ||
      (fs.existsSync(defaultExtensionDir(PHANTOM_EXTENSION_ID))
        ? defaultExtensionDir(PHANTOM_EXTENSION_ID)
        : '')
    if (!phantomDir) missing.push('E2E_EXT_PHANTOM_DIR')
    else {
      assertDirHasManifest(phantomDir, 'Phantom')
      dirs.phantomDir = phantomDir
    }
  }

  if (runNear) {
    const meteorDir =
      process.env.E2E_EXT_METEOR_DIR?.trim() ||
      (fs.existsSync(defaultExtensionDir(METEOR_EXTENSION_ID))
        ? defaultExtensionDir(METEOR_EXTENSION_ID)
        : '')
    if (!meteorDir) missing.push('E2E_EXT_METEOR_DIR')
    else {
      assertDirHasManifest(meteorDir, 'Meteor')
      dirs.meteorDir = meteorDir
    }
  }

  if (missing.length) {
    throw new Error(
      `Missing extension dirs: ${missing.join(
        ', ',
      )}. Set them in .env.e2e-mainnet.local or run \`pnpm e2e:mainnet:extensions:download\`.`,
    )
  }

  if (!Object.keys(dirs).length) {
    throw new Error(
      'No wallet extensions enabled. Set at least one of E2E_RUN_EVM=1, E2E_RUN_SOL=1, E2E_RUN_NEAR=1.',
    )
  }

  return dirs
}

export function getExtensionLoadArgs(dirs: WalletExtensionDirs): Array<string> {
  const raw = [dirs.metamaskDir, dirs.phantomDir, dirs.meteorDir]
    .filter((d): d is string => Boolean(d))
    .map((d) => path.resolve(d))

  if (!raw.length) {
    throw new Error('No extension dirs configured to load.')
  }

  return [
    `--disable-extensions-except=${raw.join(',')}`,
    `--load-extension=${raw.join(',')}`,
  ]
}

export function requireMainnetAck() {
  if ((process.env.E2E_MAINNET_ACK ?? '').trim() !== '1') {
    throw new Error(
      'Refusing to run mainnet wallet E2E. Set E2E_MAINNET_ACK=1 in .env.e2e-mainnet.local.',
    )
  }
}
