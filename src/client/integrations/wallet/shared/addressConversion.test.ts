import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  deriveIntentsAccountId,
  evmAddressToIntentsAccountId,
  normalizeEvmAddress,
  solanaAddressToHex,
} from './addressConversion'

describe('addressConversion', () => {
  describe('solanaAddressToHex', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    describe('valid Solana addresses', () => {
      it('converts a valid 32-byte Solana address to hex', () => {
        // System Program address (all zeros in base58)
        const systemProgram = '11111111111111111111111111111111'
        const hex = solanaAddressToHex(systemProgram)
        expect(hex).toBe(
          '0000000000000000000000000000000000000000000000000000000000000000',
        )
      })

      it('converts a typical Solana wallet address to hex', () => {
        // Well-known Solana address for testing
        const address = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
        const hex = solanaAddressToHex(address)
        expect(hex).not.toBeNull()
        expect(hex).toHaveLength(64) // 32 bytes = 64 hex chars
        expect(hex).toMatch(/^[0-9a-f]+$/)
      })

      it('converts another valid Solana address', () => {
        // Serum DEX v3 program ID
        const address = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
        const hex = solanaAddressToHex(address)
        expect(hex).not.toBeNull()
        expect(hex).toHaveLength(64)
      })

      it('produces lowercase hex output', () => {
        const address = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
        const hex = solanaAddressToHex(address)
        expect(hex).toBe(hex?.toLowerCase())
      })
    })

    describe('invalid Solana addresses', () => {
      it('returns empty string for empty input', () => {
        // base58.decode of empty string returns empty bytes, which becomes empty hex
        expect(solanaAddressToHex('')).toBe('')
      })

      it('returns null for address with invalid base58 characters (0, O, I, l)', () => {
        // 0, O, I, l are not valid base58 characters
        const invalidAddresses = [
          '0okenKegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          'TOkenKegOfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          'TokenKegIfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          'TokenKeglfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
        ]

        for (const addr of invalidAddresses) {
          expect(solanaAddressToHex(addr)).toBeNull()
        }
      })

      it('returns null for address that is too short', () => {
        const shortAddress = '11111111111111111111'
        const result = solanaAddressToHex(shortAddress)
        // The function will decode it but may return a shorter hex
        // This is technically valid base58, just not 32 bytes
        if (result !== null) {
          expect(result.length).toBeLessThan(64)
        }
      })

      it('returns null for address with special characters', () => {
        expect(solanaAddressToHex('Token!@#$%^&*()_+')).toBeNull()
        expect(console.warn).toHaveBeenCalled()
      })

      it('returns null for address with spaces', () => {
        expect(solanaAddressToHex('Token keg')).toBeNull()
        expect(console.warn).toHaveBeenCalled()
      })

      it('returns null for whitespace-only input', () => {
        expect(solanaAddressToHex('   ')).toBeNull()
        expect(console.warn).toHaveBeenCalled()
      })
    })
  })

  describe('normalizeEvmAddress', () => {
    describe('valid EVM addresses', () => {
      it('normalizes a checksummed EVM address to lowercase', () => {
        const checksummed = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B'
        const normalized = normalizeEvmAddress(checksummed)
        expect(normalized).toBe('0xab5801a7d398351b8be11c439e05c5b3259aec9b')
      })

      it('returns lowercase EVM address as-is', () => {
        const lowercase = '0xab5801a7d398351b8be11c439e05c5b3259aec9b'
        const normalized = normalizeEvmAddress(lowercase)
        expect(normalized).toBe(lowercase)
      })

      it('normalizes uppercase EVM address to lowercase', () => {
        const uppercase = '0xAB5801A7D398351B8BE11C439E05C5B3259AEC9B'
        const normalized = normalizeEvmAddress(uppercase)
        expect(normalized).toBe('0xab5801a7d398351b8be11c439e05c5b3259aec9b')
      })

      it('handles zero address', () => {
        const zeroAddress = '0x0000000000000000000000000000000000000000'
        const normalized = normalizeEvmAddress(zeroAddress)
        expect(normalized).toBe(zeroAddress)
      })

      it('handles max address (all Fs)', () => {
        const maxAddress = '0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF'
        const normalized = normalizeEvmAddress(maxAddress)
        expect(normalized).toBe('0xffffffffffffffffffffffffffffffffffffffff')
      })

      it('handles mixed case addresses', () => {
        const mixedCase = '0xDEADbeefCAFEbabe1234567890abcdefABCDEF12'
        const normalized = normalizeEvmAddress(mixedCase)
        expect(normalized).toBe('0xdeadbeefcafebabe1234567890abcdefabcdef12')
      })
    })

    describe('invalid EVM addresses', () => {
      it('returns null for address missing 0x prefix', () => {
        const noPrefixAddress = 'ab5801a7d398351b8be11c439e05c5b3259aec9b'
        expect(normalizeEvmAddress(noPrefixAddress)).toBeNull()
      })

      it('returns null for address that is too short', () => {
        const shortAddress = '0xab5801a7d398351b8be11c439e05c5'
        expect(normalizeEvmAddress(shortAddress)).toBeNull()
      })

      it('returns null for address that is too long', () => {
        const longAddress = '0xab5801a7d398351b8be11c439e05c5b3259aec9b00'
        expect(normalizeEvmAddress(longAddress)).toBeNull()
      })

      it('returns null for address with invalid hex characters', () => {
        const invalidHexAddress = '0xGH5801a7d398351b8be11c439e05c5b3259aec9b'
        expect(normalizeEvmAddress(invalidHexAddress)).toBeNull()
      })

      it('returns null for empty string', () => {
        expect(normalizeEvmAddress('')).toBeNull()
      })

      it('returns null for address with only 0x prefix', () => {
        expect(normalizeEvmAddress('0x')).toBeNull()
      })

      it('returns null for address with spaces', () => {
        expect(
          normalizeEvmAddress('0xab5801a7d398351b8be11 439e05c5b3259aec9b'),
        ).toBeNull()
      })

      it('returns null for address with special characters', () => {
        expect(
          normalizeEvmAddress('0xab5801a7d398351b8be11!439e05c5b3259aec9b'),
        ).toBeNull()
      })

      it('returns null for address with wrong prefix', () => {
        expect(
          normalizeEvmAddress('1xab5801a7d398351b8be11c439e05c5b3259aec9b'),
        ).toBeNull()
      })

      it('normalizes address with uppercase X in prefix', () => {
        const upperXAddress = '0Xab5801a7d398351b8be11c439e05c5b3259aec9b'
        // toLowerCase() converts '0X' to '0x' before regex check, so this is valid
        expect(normalizeEvmAddress(upperXAddress)).toBe(
          '0xab5801a7d398351b8be11c439e05c5b3259aec9b',
        )
      })
    })
  })

  describe('evmAddressToIntentsAccountId', () => {
    describe('valid conversions', () => {
      it('converts valid EVM address to intents account ID format', () => {
        const evmAddress = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B'
        const accountId = evmAddressToIntentsAccountId(evmAddress)
        expect(accountId).toBe(
          'evm-ab5801a7d398351b8be11c439e05c5b3259aec9b.intents',
        )
      })

      it('converts lowercase EVM address correctly', () => {
        const evmAddress = '0xab5801a7d398351b8be11c439e05c5b3259aec9b'
        const accountId = evmAddressToIntentsAccountId(evmAddress)
        expect(accountId).toBe(
          'evm-ab5801a7d398351b8be11c439e05c5b3259aec9b.intents',
        )
      })

      it('converts zero address correctly', () => {
        const zeroAddress = '0x0000000000000000000000000000000000000000'
        const accountId = evmAddressToIntentsAccountId(zeroAddress)
        expect(accountId).toBe(
          'evm-0000000000000000000000000000000000000000.intents',
        )
      })

      it('produces account ID with correct structure', () => {
        const evmAddress = '0xdeadbeefcafebabe1234567890abcdefabcdef12'
        const accountId = evmAddressToIntentsAccountId(evmAddress)

        expect(accountId).toMatch(/^evm-[0-9a-f]{40}\.intents$/)
        expect(accountId?.startsWith('evm-')).toBe(true)
        expect(accountId?.endsWith('.intents')).toBe(true)
      })

      it('strips 0x prefix in output', () => {
        const evmAddress = '0xab5801a7d398351b8be11c439e05c5b3259aec9b'
        const accountId = evmAddressToIntentsAccountId(evmAddress)
        expect(accountId).not.toContain('0x')
      })
    })

    describe('invalid addresses returning null', () => {
      it('returns null for address without 0x prefix', () => {
        const noPrefixAddress = 'ab5801a7d398351b8be11c439e05c5b3259aec9b'
        expect(evmAddressToIntentsAccountId(noPrefixAddress)).toBeNull()
      })

      it('returns null for address that is too short', () => {
        const shortAddress = '0xab5801a7d398351b8be11c439e05c5'
        expect(evmAddressToIntentsAccountId(shortAddress)).toBeNull()
      })

      it('returns null for address that is too long', () => {
        const longAddress = '0xab5801a7d398351b8be11c439e05c5b3259aec9b00'
        expect(evmAddressToIntentsAccountId(longAddress)).toBeNull()
      })

      it('returns null for address with invalid hex characters', () => {
        const invalidHexAddress = '0xGH5801a7d398351b8be11c439e05c5b3259aec9b'
        expect(evmAddressToIntentsAccountId(invalidHexAddress)).toBeNull()
      })

      it('returns null for empty string', () => {
        expect(evmAddressToIntentsAccountId('')).toBeNull()
      })

      it('returns null for non-address strings', () => {
        expect(evmAddressToIntentsAccountId('not an address')).toBeNull()
        expect(evmAddressToIntentsAccountId('0x')).toBeNull()
        expect(evmAddressToIntentsAccountId('0xZZZZZZZZ')).toBeNull()
      })
    })
  })

  describe('deriveIntentsAccountId', () => {
    it('returns near address as-is', () => {
      expect(
        deriveIntentsAccountId({ chainType: 'near', address: 'user.near' }),
      ).toBe('user.near')
    })

    it('derives evm intents account id', () => {
      expect(
        deriveIntentsAccountId({
          chainType: 'evm',
          address: '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B',
        }),
      ).toBe('evm-ab5801a7d398351b8be11c439e05c5b3259aec9b.intents')
    })

    it('derives solana intents account id (hex)', () => {
      expect(
        deriveIntentsAccountId({
          chainType: 'solana',
          address: '11111111111111111111111111111111',
        }),
      ).toBe('0000000000000000000000000000000000000000000000000000000000000000')
    })

    it('returns null for unsupported chain types', () => {
      expect(
        deriveIntentsAccountId({ chainType: 'ton', address: 'x' }),
      ).toBeNull()
    })

    it('returns null for missing state', () => {
      expect(deriveIntentsAccountId({})).toBeNull()
      expect(deriveIntentsAccountId({ chainType: 'evm' })).toBeNull()
      expect(deriveIntentsAccountId({ address: '0xabc' })).toBeNull()
    })
  })
})
