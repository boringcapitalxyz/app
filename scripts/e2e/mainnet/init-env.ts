import fs from 'node:fs'
import path from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'

import { generateMnemonic, mnemonicToAccount } from 'viem/accounts'
import { mnemonicToSeedSync } from '@scure/bip39'
import { wordlist as englishWordlist } from '@scure/bip39/wordlists/english'
import { base58 } from '@scure/base'
import nacl from 'tweetnacl'
import { Keypair } from '@solana/web3.js'

function getRepoRoot(): string {
  return process.cwd()
}

function ensureNotExists(filePath: string) {
  if (fs.existsSync(filePath)) {
    throw new Error(
      `Refusing to overwrite existing file: ${filePath}\nDelete it or move it aside, then re-run.`,
    )
  }
}

function writeFileSecure(filePath: string, contents: string) {
  fs.writeFileSync(filePath, contents, { encoding: 'utf8', mode: 0o600 })
}

function randomPassword(): string {
  // Human-typable, but not trivial.
  return `pw-${randomBytes(6).toString('hex')}`
}

function u32be(n: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0, 0)
  return b
}

function slip10Ed25519Master(seed: Uint8Array): {
  key: Buffer
  chainCode: Buffer
} {
  const I = createHmac('sha512', Buffer.from('ed25519 seed', 'utf8'))
    .update(Buffer.from(seed))
    .digest()
  return { key: I.subarray(0, 32), chainCode: I.subarray(32, 64) }
}

function slip10Ed25519DeriveHardened(
  node: { key: Buffer; chainCode: Buffer },
  index: number,
): { key: Buffer; chainCode: Buffer } {
  const hardened = (index | 0x80000000) >>> 0
  const data = Buffer.concat([Buffer.from([0]), node.key, u32be(hardened)])
  const I = createHmac('sha512', node.chainCode).update(data).digest()
  return { key: I.subarray(0, 32), chainCode: I.subarray(32, 64) }
}

function deriveEd25519SeedFromMnemonic(params: {
  mnemonic: string
  path: Array<number>
}): Uint8Array {
  const seed = mnemonicToSeedSync(params.mnemonic) // 64 bytes
  let node = slip10Ed25519Master(seed)
  for (const idx of params.path) {
    node = slip10Ed25519DeriveHardened(node, idx)
  }
  return new Uint8Array(node.key)
}

function toNearKeys(): {
  accountId: string
  publicKey: string
  privateKey: string
} {
  const kp = nacl.sign.keyPair()
  const pub = kp.publicKey
  const sec = kp.secretKey

  const accountId = Buffer.from(pub).toString('hex')
  const publicKey = `ed25519:${base58.encode(pub)}`
  const privateKey = `ed25519:${base58.encode(sec)}`

  return { accountId, publicKey, privateKey }
}

function toSolanaFromMnemonic(mnemonic: string): {
  address: string
} {
  // Phantom commonly uses BIP44 for Solana: m/44'/501'/0'/0'
  const seed = deriveEd25519SeedFromMnemonic({
    mnemonic,
    path: [44, 501, 0, 0],
  })
  const keypair = Keypair.fromSeed(seed)
  return { address: keypair.publicKey.toBase58() }
}

function buildEnvFile(params: {
  walletPassword: string
  mmMnemonic: string
  phantomMnemonic: string
  near: { accountId: string; publicKey: string; privateKey: string }
}): string {
  // Keep it simple: only write secrets + safest defaults.
  return [
    '# Local-only mainnet wallet E2E secrets (DO NOT COMMIT)',
    'E2E_MAINNET_ACK=1',
    '',
    `E2E_WALLET_PASSWORD=${params.walletPassword}`,
    '',
    `E2E_MM_SEED_PHRASE=${params.mmMnemonic}`,
    `E2E_PHANTOM_SEED_PHRASE=${params.phantomMnemonic}`,
    '',
    `E2E_NEAR_ACCOUNT_ID=${params.near.accountId}`,
    `E2E_NEAR_PUBLIC_KEY=${params.near.publicKey}`,
    `E2E_NEAR_PRIVATE_KEY=${params.near.privateKey}`,
    '',
    '# Run toggles',
    'E2E_RUN_EVM=1',
    'E2E_RUN_SOL=1',
    'E2E_RUN_NEAR=0',
    '',
    '# Safety limits',
    'E2E_MAX_USDC=2',
    'E2E_DEPOSIT_AMOUNT=0.5',
    'E2E_SOL_SYMBOL=USDT',
    '',
    '# Recommend funding only one low-fee EVM chain',
    'E2E_EVM_CHAIN_PREFERENCE=base',
    '',
    '# 1Click API',
    'ONECLICK_BASE_URL=https://1click.chaindefuser.com',
    'ONECLICK_API_KEY=',
    'ONECLICK_REFERRAL=',
    'ONECLICK_INTENTS_ACCOUNT=',
    'ONECLICK_DEADLINE_MS=',
    '',
    '# Optional: dedicated RPCs',
    'VITE_SOLANA_RPC_ENDPOINT=',
    'VITE_WALLETCONNECT_PROJECT_ID=',
    '',
  ].join('\n')
}

function main() {
  const root = getRepoRoot()
  const outFile = path.join(root, '.env.e2e-mainnet.local')
  ensureNotExists(outFile)

  const walletPassword =
    process.env.E2E_WALLET_PASSWORD?.trim() || randomPassword()

  const mmMnemonic = generateMnemonic(englishWordlist)
  const mmAccount = mnemonicToAccount(mmMnemonic)

  const phantomMnemonic = generateMnemonic(englishWordlist)
  const sol = toSolanaFromMnemonic(phantomMnemonic)

  const near = toNearKeys()

  const envText = buildEnvFile({
    walletPassword,
    mmMnemonic,
    phantomMnemonic,
    near,
  })
  writeFileSecure(outFile, envText)

  // Print ONLY public addresses (safe).
  console.log('[e2e-mainnet] wrote .env.e2e-mainnet.local')
  console.log('')
  console.log('Fund these burner accounts:')
  console.log(`- MetaMask (EVM) address:   ${mmAccount.address}`)
  console.log(`- Phantom (Solana) address: ${sol.address}`)
  console.log(`- Meteor (NEAR) accountId:  ${near.accountId}`)
  console.log(`- Meteor (NEAR) publicKey:  ${near.publicKey}`)
}

try {
  main()
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err)
  console.error(`[e2e-mainnet] error: ${msg}`)
  process.exit(1)
}
