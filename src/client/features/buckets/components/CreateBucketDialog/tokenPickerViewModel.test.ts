import { describe, expect, it } from 'vitest'

import {
  filterAddableComponentTokens,
  getAddableComponentTokens,
  groupAddableComponentTokens,
  normalizeComponentTokenOptions,
  resolvePendingTokenId,
} from './tokenPickerViewModel'
import type { BucketComponentTokenOption } from './types'

import type { Bucket } from '@/shared/domain/types'

function token(input: BucketComponentTokenOption): BucketComponentTokenOption {
  return input
}

describe('tokenPickerViewModel', () => {
  it('normalizes canonical NEAR component labels while preserving token IDs', () => {
    const options = normalizeComponentTokenOptions([
      token({ id: 'nep141:wrap.near', symbol: 'wNEAR', blockchain: 'near' }),
      token({ id: 'nep141:btc.omft.near', symbol: 'BTC', blockchain: 'near' }),
    ])

    expect(options).toEqual([
      { id: 'nep141:wrap.near', symbol: 'NEAR', blockchain: 'near' },
      { id: 'nep141:btc.omft.near', symbol: 'BTC', blockchain: 'near' },
    ])
  })

  it('filters out tokens that share a selected symbol', () => {
    const options = [
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'eth:usdc', symbol: 'USDC', blockchain: 'eth' }),
      token({ id: 'near:btc', symbol: 'BTC', blockchain: 'near' }),
    ]
    const components: Bucket['components'] = [
      { assetId: 'near:usdc', weightBps: 5000 },
    ]

    const addable = getAddableComponentTokens(options, components)
    expect(addable.map((t) => t.id)).toEqual(['near:btc'])
  })

  it('hides ETH variants on other chains after selecting ETH', () => {
    const options = [
      token({ id: 'eth:eth', symbol: 'ETH', blockchain: 'eth' }),
      token({ id: 'base:eth', symbol: 'ETH', blockchain: 'base' }),
      token({ id: 'op:eth', symbol: 'ETH', blockchain: 'op' }),
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
    ]
    const components: Bucket['components'] = [
      {
        assetId: 'eth:eth',
        weightBps: 5000,
        token: { symbol: 'eth' },
      },
    ]

    const addable = getAddableComponentTokens(options, components)
    expect(addable.map((t) => t.id)).toEqual(['near:usdc'])
  })

  it('falls back to option symbol when selected component token metadata is missing', () => {
    const options = [
      token({ id: 'eth:eth', symbol: 'ETH', blockchain: 'eth' }),
      token({ id: 'base:eth', symbol: 'ETH', blockchain: 'base' }),
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
    ]
    const components: Bucket['components'] = [
      { assetId: 'eth:eth', weightBps: 5000 },
    ]

    const addable = getAddableComponentTokens(options, components)
    expect(addable.map((t) => t.id)).toEqual(['near:usdc'])
  })

  it('filters addable tokens by symbol only (case-insensitive)', () => {
    const addable = [
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'sol:usdt', symbol: 'USDT', blockchain: 'sol' }),
      token({ id: 'eth:weth', symbol: 'WETH', blockchain: 'eth' }),
    ]

    expect(
      filterAddableComponentTokens(addable, 'usd').map((t) => t.id),
    ).toEqual(['near:usdc', 'sol:usdt'])
    expect(
      filterAddableComponentTokens(addable, 'eth').map((t) => t.id),
    ).toEqual(['eth:weth'])
    expect(
      filterAddableComponentTokens(addable, 'near').map((t) => t.id),
    ).toEqual([])
  })

  it('groups rows by symbol and auto-selects the chain with highest volume', () => {
    const grouped = groupAddableComponentTokens([
      token({
        id: 'sol:usdt-z',
        symbol: 'USDT',
        blockchain: 'sol',
        volume24hUsd: 2_000_000,
      }),
      token({
        id: 'eth:usdt-a',
        symbol: 'USDT',
        blockchain: 'eth',
        icon: 'https://example.com/usdt.png',
        volume24hUsd: 4_000_000,
      }),
      token({ id: 'near:btc', symbol: 'BTC', blockchain: 'near' }),
      token({
        id: 'eth:usdt-b',
        symbol: 'USDT',
        blockchain: 'eth',
        volume24hUsd: 3_000_000,
      }),
    ])

    expect(grouped.map((group) => group.symbol)).toEqual(['BTC', 'USDT'])

    const usdtGroup = grouped.find((group) => group.symbol === 'USDT')
    expect(usdtGroup).toBeDefined()
    expect(usdtGroup?.preferredToken.id).toBe('eth:usdt-a')
  })

  it('falls back to chain preference when volume metadata is missing', () => {
    const grouped = groupAddableComponentTokens([
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'eth:usdc', symbol: 'USDC', blockchain: 'eth' }),
    ])

    expect(grouped).toHaveLength(1)
    expect(grouped[0]?.preferredToken.id).toBe('eth:usdc')
  })

  it('resolves pending token id when current selection is missing', () => {
    const grouped = groupAddableComponentTokens([
      token({
        id: 'near:usdc',
        symbol: 'USDC',
        blockchain: 'near',
        volume24hUsd: 2_000_000,
      }),
      token({
        id: 'eth:usdc',
        symbol: 'USDC',
        blockchain: 'eth',
        volume24hUsd: 1_000_000,
      }),
      token({ id: 'eth:weth', symbol: 'WETH', blockchain: 'eth' }),
    ])

    expect(resolvePendingTokenId('', grouped)).toBe('near:usdc')
    expect(resolvePendingTokenId('eth:weth', grouped)).toBe('eth:weth')
    expect(resolvePendingTokenId('missing', grouped)).toBe('near:usdc')
    expect(resolvePendingTokenId('near:usdc', [])).toBe('')
  })
})
