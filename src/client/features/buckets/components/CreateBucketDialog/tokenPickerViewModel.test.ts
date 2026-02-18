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

  it('groups rows by symbol and sorts rows by chain abbreviation then id', () => {
    const grouped = groupAddableComponentTokens([
      token({ id: 'sol:usdt-z', symbol: 'USDT', blockchain: 'sol' }),
      token({
        id: 'eth:usdt-a',
        symbol: 'USDT',
        blockchain: 'eth',
        icon: 'https://example.com/usdt.png',
      }),
      token({ id: 'near:btc', symbol: 'BTC', blockchain: 'near' }),
      token({ id: 'eth:usdt-b', symbol: 'USDT', blockchain: 'eth' }),
    ])

    expect(grouped.map((group) => group.symbol)).toEqual(['BTC', 'USDT'])

    const usdtGroup = grouped.find((group) => group.symbol === 'USDT')
    expect(usdtGroup).toBeDefined()
    expect(usdtGroup?.hasMultipleChains).toBe(true)
    expect(usdtGroup?.rows.map((row) => row.id)).toEqual([
      'eth:usdt-a',
      'eth:usdt-b',
      'sol:usdt-z',
    ])
  })

  it('resolves pending token id when current selection is missing', () => {
    const filtered = [
      token({ id: 'near:usdc', symbol: 'USDC', blockchain: 'near' }),
      token({ id: 'eth:usdc', symbol: 'USDC', blockchain: 'eth' }),
    ]

    expect(resolvePendingTokenId('', filtered)).toBe('near:usdc')
    expect(resolvePendingTokenId('eth:usdc', filtered)).toBe('eth:usdc')
    expect(resolvePendingTokenId('missing', filtered)).toBe('near:usdc')
    expect(resolvePendingTokenId('near:usdc', [])).toBe('')
  })
})
