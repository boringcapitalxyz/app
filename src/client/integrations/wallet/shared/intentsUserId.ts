import { keccak_256 } from '@noble/hashes/sha3'
import { base32, base58, hex } from '@scure/base'

import type { ChainType } from '@/client/integrations/wallet'

function calculateCrc16Xmodem(payload: Uint8Array): Uint8Array {
  let crc = 0x0000
  for (const byte of payload) {
    crc ^= (byte & 0xff) << 8
    for (let i = 0; i < 8; i++) {
      crc =
        (crc & 0x8000) !== 0
          ? ((crc << 1) ^ 0x1021) & 0xffff
          : (crc << 1) & 0xffff
    }
  }

  // Stellar StrKey uses little-endian CRC16
  return new Uint8Array([crc & 0xff, (crc >> 8) & 0xff])
}

function stellarAddressToBytes(encoded: string): Uint8Array | null {
  try {
    const decoded = base32.decode(encoded)
    if (decoded.length < 3) return null

    const payload = decoded.slice(0, -2)
    const checksum = decoded.slice(-2)
    const data = payload.slice(1)

    if (encoded !== base32.encode(decoded)) return null

    const expected = calculateCrc16Xmodem(payload)
    if (expected.length !== checksum.length) return null
    if (expected[0] !== checksum[0] || expected[1] !== checksum[1]) return null

    return new Uint8Array(data)
  } catch {
    return null
  }
}

function parseWebAuthnPublicKey(formatted: string): {
  curveType: 'p256' | 'ed25519'
  publicKey: Uint8Array
} | null {
  const delimiter = formatted.indexOf(':')
  if (delimiter <= 0) return null
  const curveType = formatted.slice(0, delimiter)
  const payload = formatted.slice(delimiter + 1)
  if (!payload) return null

  if (curveType === 'p256') {
    try {
      const publicKey = base58.decode(payload)
      if (publicKey.length !== 64) return null
      return { curveType, publicKey }
    } catch {
      return null
    }
  }

  if (curveType === 'ed25519') {
    try {
      const publicKey = base58.decode(payload)
      if (publicKey.length !== 32) return null
      return { curveType, publicKey }
    } catch {
      return null
    }
  }

  return null
}

function webAuthnIdentifierToIntentsUserId(credential: string): string | null {
  const parsed = parseWebAuthnPublicKey(credential)
  if (!parsed) return null

  if (parsed.curveType === 'p256') {
    const prefix = new TextEncoder().encode('p256')
    const input = new Uint8Array(prefix.length + parsed.publicKey.length)
    input.set(prefix, 0)
    input.set(parsed.publicKey, prefix.length)
    const addressBytes = keccak_256(input).slice(-20)
    return `0x${hex.encode(addressBytes)}`
  }

  return hex.encode(parsed.publicKey)
}

function tronAddressToIntentsUserId(address: string): string | null {
  try {
    const payload = base58.decode(address)
    if (payload.length < 21) return null
    const addressBytes = payload.slice(0, 21)
    if (addressBytes[0] !== 0x41) return null
    const fullHex = hex.encode(addressBytes)
    if (fullHex.length < 2) return null
    return `0x${fullHex.slice(2)}`
  } catch {
    return null
  }
}

export function deriveIntentsUserId(state: {
  chainType?: ChainType
  address?: string
}): string | null {
  const chainType = state.chainType
  const address = state.address?.trim()
  if (!chainType || !address) return null

  try {
    switch (chainType) {
      case 'near':
      case 'evm':
        return address.toLowerCase()
      case 'solana':
        return hex.encode(base58.decode(address))
      case 'webauthn':
        return webAuthnIdentifierToIntentsUserId(address)
      case 'ton': {
        if (address.length !== 64) return null
        hex.decode(address)
        return address.toLowerCase()
      }
      case 'stellar': {
        const bytes = stellarAddressToBytes(address)
        if (!bytes) return null
        return hex.encode(bytes)
      }
      case 'tron':
        return tronAddressToIntentsUserId(address)
      default:
        return null
    }
  } catch {
    return null
  }
}
