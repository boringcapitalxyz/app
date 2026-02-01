import path from 'node:path'
import { createHmac } from 'node:crypto'

import { mnemonicToAccount } from 'viem/accounts'
import { mnemonicToSeedSync } from '@scure/bip39'
import { Keypair } from '@solana/web3.js'

import { loadDotenvFiles } from '../../../e2e/mainnet/fixtures/dotenv'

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
  const seed = mnemonicToSeedSync(params.mnemonic)
  let node = slip10Ed25519Master(seed)
  for (const idx of params.path) {
    node = slip10Ed25519DeriveHardened(node, idx)
  }
  return new Uint8Array(node.key)
}

function deriveSolanaAddressFromMnemonic(mnemonic: string): string {
  // Phantom commonly uses m/44'/501'/0'/0'
  const seed = deriveEd25519SeedFromMnemonic({
    mnemonic,
    path: [44, 501, 0, 0],
  })
  return Keypair.fromSeed(seed).publicKey.toBase58()
}

function main() {
  loadDotenvFiles([
    path.resolve('.env.e2e-mainnet'),
    path.resolve('.env.e2e-mainnet.local'),
  ])

  const mmMnemonic = process.env.E2E_MM_SEED_PHRASE?.trim()
  const phantomMnemonic = process.env.E2E_PHANTOM_SEED_PHRASE?.trim()

  if (mmMnemonic) {
    const evm = mnemonicToAccount(mmMnemonic)
    console.log(`MetaMask (EVM) address:   ${evm.address}`)
  } else {
    console.log('MetaMask (EVM) address:   (missing E2E_MM_SEED_PHRASE)')
  }

  if (phantomMnemonic) {
    const sol = deriveSolanaAddressFromMnemonic(phantomMnemonic)
    console.log(`Phantom (Solana) address: ${sol}`)
  } else {
    console.log('Phantom (Solana) address: (missing E2E_PHANTOM_SEED_PHRASE)')
  }

  const nearAccountId = process.env.E2E_NEAR_ACCOUNT_ID?.trim()
  if (nearAccountId) {
    console.log(`Meteor (NEAR) accountId:  ${nearAccountId}`)
  } else {
    console.log('Meteor (NEAR) accountId:  (missing E2E_NEAR_ACCOUNT_ID)')
  }
}

try {
  main()
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err)
  console.error(`[e2e-mainnet] error: ${msg}`)
  process.exit(1)
}
