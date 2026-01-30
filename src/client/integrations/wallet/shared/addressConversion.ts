import { base58 } from '@scure/base'

import type { ChainType } from '../context'

/**
 * Converts a Solana base58 address to its hex representation (intents account ID format).
 * Returns null if the address is invalid.
 */
export function solanaAddressToHex(address: string): string | null {
  try {
    const bytes = base58.decode(address)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch (err) {
    console.warn('Failed to decode Solana address:', err)
    return null
  }
}

/**
 * Validates and normalizes an EVM address.
 * Returns null if the address is invalid.
 */
export function normalizeEvmAddress(address: string): string | null {
  const normalized = address.toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(normalized)) {
    return null
  }
  return normalized
}

/**
 * Converts an EVM address to its intents account ID format.
 * Returns null if the address is invalid.
 */
export function evmAddressToIntentsAccountId(address: string): string | null {
  const normalized = normalizeEvmAddress(address)
  if (!normalized) return null
  return `evm-${normalized.slice(2)}.intents`
}

export function deriveIntentsAccountId(state: {
  chainType?: ChainType
  address?: string
}): string | null {
  const chainType = state.chainType
  const address = state.address
  if (!chainType || !address) return null
  if (chainType === 'near') return address
  if (chainType === 'evm') return evmAddressToIntentsAccountId(address)
  if (chainType === 'solana') return solanaAddressToHex(address)
  return null
}
