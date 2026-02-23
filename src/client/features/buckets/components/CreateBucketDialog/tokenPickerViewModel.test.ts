import { describe, expect, it } from 'vitest'

import {
  filterAddableComponentTokens,
  getAddableComponentTokens,
  groupAddableComponentTokens,
  resolvePendingTokenId,
} from './tokenPickerViewModel'
import type { BucketComponentTokenOption } from './types'

import type { Bucket } from '@/shared/domain/types'

function token(input: BucketComponentTokenOption): BucketComponentTokenOption {
  return input
}

describe('tokenPickerViewModel', () => {
  it('filters out already selected component tokens', () => {
    const options = [
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'eth:usdc', symbol: 'USDC', blockchain: 'eth' }),
    ]
    const components: Bucket['components'] = [
      { assetId: 'near:usdc', weightBps: 5000 },
    ]

    const addable = getAddableComponentTokens(options, components)
    expect(addable.map((t) => t.id)).toEqual(['eth:usdc'])
  })

  it('filters addable tokens by symbol or id (case-insensitive)', () => {
    const addable = [
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'sol:usdt', symbol: 'USDT', blockchain: 'sol' }),
      token({ id: 'eth:weth', symbol: 'WETH', blockchain: 'eth' }),
    ]

    expect(
      filterAddableComponentTokens(addable, 'usd').map((t) => t.id),
    ).toEqual(['near:usdc', 'sol:usdt'])
    expect(
      filterAddableComponentTokens(addable, 'ETH:W').map((t) => t.id),
    ).toEqual(['eth:weth'])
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
