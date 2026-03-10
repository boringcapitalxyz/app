import { describe, expect, it } from 'vitest'

import { buildCloseSymbolOptions, pickCloseToTokenId } from './closeRoutes'

import type { DepositToken } from '@/client/features/deposit'

function token(overrides: Partial<DepositToken>): DepositToken {
  return {
    id: 'token-id',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'near',
    ...overrides,
  }
}

describe('buildCloseSymbolOptions', () => {
  it('keeps only USDC/USDT and sorts USDC first', () => {
    const options = buildCloseSymbolOptions([
      token({ id: 'xrp-near', symbol: 'XRP' }),
      token({ id: 'usdt-near', symbol: 'USDT' }),
      token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
    ])

    expect(options).toEqual([
      { symbol: 'USDC', icon: undefined },
      { symbol: 'USDT', icon: undefined },
    ])
  })
})

describe('pickCloseToTokenId', () => {
  const tokens: Array<DepositToken> = [
    token({ id: 'usdc-near', symbol: 'USDC', blockchain: 'near' }),
    token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
    token({ id: 'usdc-base', symbol: 'USDC', blockchain: 'base' }),
    token({ id: 'usdc-eth', symbol: 'USDC', blockchain: 'eth' }),
    token({ id: 'usdt-near', symbol: 'USDT', blockchain: 'near' }),
  ]

  it('prefers connected wallet chain first', () => {
    const selected = pickCloseToTokenId({
      tokens,
      closeToSymbol: 'USDC',
      walletChainType: 'solana',
      walletNetwork: undefined,
    })
    expect(selected).toBe('usdc-sol')
  })

  it('falls back to near token when connected chain token is missing', () => {
    const selected = pickCloseToTokenId({
      tokens: tokens.filter((t) => t.id !== 'usdc-sol'),
      closeToSymbol: 'USDC',
      walletChainType: 'solana',
      walletNetwork: undefined,
    })
    expect(selected).toBe('usdc-near')
  })

  it('uses network-aware evm candidates before near fallback', () => {
    const selected = pickCloseToTokenId({
      tokens,
      closeToSymbol: 'USDC',
      walletChainType: 'evm',
      walletNetwork: 'eth:8453',
    })
    expect(selected).toBe('usdc-base')
  })

  it('falls back to any chain token when no preferred or near token exists', () => {
    const selected = pickCloseToTokenId({
      tokens: [
        token({ id: 'usdt-arb', symbol: 'USDT', blockchain: 'arb' }),
        token({ id: 'usdt-op', symbol: 'USDT', blockchain: 'op' }),
      ],
      closeToSymbol: 'USDT',
      walletChainType: 'near',
      walletNetwork: undefined,
    })
    expect(selected).toBe('usdt-arb')
  })
})
