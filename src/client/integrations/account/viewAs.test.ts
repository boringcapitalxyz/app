import { describe, expect, it } from 'vitest'

import {
  parseViewAsParam,
  readViewAsFromSearch,
  serializeViewAs,
} from './viewAs'

describe('viewAs query parsing', () => {
  it('parses and normalizes EVM viewAs values', () => {
    const parsed = parseViewAsParam(
      'evm:0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B',
    )

    expect(parsed.error).toBeNull()
    expect(parsed.value).toEqual({
      chainType: 'evm',
      address: '0xab5801a7d398351b8be11c439e05c5b3259aec9b',
      raw: 'evm:0xab5801a7d398351b8be11c439e05c5b3259aec9b',
    })
  })

  it('parses and normalizes NEAR viewAs values', () => {
    const parsed = parseViewAsParam('near:Alice.Near')

    expect(parsed.error).toBeNull()
    expect(parsed.value).toEqual({
      chainType: 'near',
      address: 'alice.near',
      raw: 'near:alice.near',
    })
  })

  it('accepts valid Solana addresses', () => {
    const parsed = parseViewAsParam('solana:11111111111111111111111111111111')
    expect(parsed.error).toBeNull()
    expect(parsed.value?.chainType).toBe('solana')
    expect(parsed.value?.address).toBe('11111111111111111111111111111111')
  })

  it('accepts valid TON addresses', () => {
    const parsed = parseViewAsParam(
      'ton:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    )
    expect(parsed.error).toBeNull()
    expect(parsed.value?.chainType).toBe('ton')
  })

  it('accepts valid TRON addresses', () => {
    const parsed = parseViewAsParam('tron:T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb')
    expect(parsed.error).toBeNull()
    expect(parsed.value).toEqual({
      chainType: 'tron',
      address: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
      raw: 'tron:T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
    })
  })

  it('accepts valid WebAuthn addresses', () => {
    const parsed = parseViewAsParam(
      'webauthn:ed25519:11111111111111111111111111111111',
    )
    expect(parsed.error).toBeNull()
    expect(parsed.value?.chainType).toBe('webauthn')
  })

  it('returns error for invalid format', () => {
    const parsed = parseViewAsParam('evm')
    expect(parsed.value).toBeNull()
    expect(parsed.error).toContain('Invalid `viewAs` format')
  })

  it('returns error for unsupported chains', () => {
    const parsed = parseViewAsParam('btc:bc1q...')
    expect(parsed.value).toBeNull()
    expect(parsed.error).toContain('Unsupported `viewAs` chain')
  })

  it('returns error for invalid address', () => {
    const parsed = parseViewAsParam('evm:not-an-address')
    expect(parsed.value).toBeNull()
    expect(parsed.error).toContain('Invalid EVM address')
  })

  it('reads viewAs from search params', () => {
    expect(readViewAsFromSearch('?a=1&viewAs=evm%3A0xabc&b=2')).toBe(
      'evm:0xabc',
    )
    expect(readViewAsFromSearch('?a=1')).toBeNull()
  })

  it('serializes viewAs values', () => {
    expect(
      serializeViewAs({
        chainType: 'near',
        address: 'alice.near',
      }),
    ).toBe('near:alice.near')
  })
})
