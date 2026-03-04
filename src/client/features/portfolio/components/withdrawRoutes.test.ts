import { describe, expect, it } from 'vitest'

import {
  buildWithdrawNetworkOptions,
  pickWithdrawDestination,
  pickWithdrawDestinationTokenId,
} from './withdrawRoutes'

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

describe('buildWithdrawNetworkOptions', () => {
  it('keeps only matching symbol options and puts origin chain first', () => {
    const options = buildWithdrawNetworkOptions({
      tokens: [
        token({ id: 'usdc-near', symbol: 'USDC', blockchain: 'near' }),
        token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
        token({ id: 'usdt-near', symbol: 'USDT', blockchain: 'near' }),
      ],
      originToken: token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
    })

    expect(options.map((option) => option.chainSlug)).toEqual(['sol', 'near'])
    expect(options.map((option) => option.tokenId)).toEqual([
      'usdc-sol',
      'usdc-near',
    ])
  })

  it('prefers non-1cs token ids for non-origin chains', () => {
    const options = buildWithdrawNetworkOptions({
      tokens: [
        token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
        token({
          id: '1cs_v1:near:nep141:usdc.fakes',
          symbol: 'USDC',
          blockchain: 'near',
        }),
        token({ id: 'nep141:usdc.fakes', symbol: 'USDC', blockchain: 'near' }),
      ],
      originToken: token({ id: 'usdc-sol', symbol: 'USDC', blockchain: 'sol' }),
    })

    expect(options.find((option) => option.chainSlug === 'near')?.tokenId).toBe(
      'nep141:usdc.fakes',
    )
  })

  it('keeps the exact origin token id on origin chain', () => {
    const options = buildWithdrawNetworkOptions({
      tokens: [
        token({
          id: '1cs_v1:sol:spl:abc',
          symbol: 'USDC',
          blockchain: 'sol',
        }),
        token({ id: 'sol:spl:abc', symbol: 'USDC', blockchain: 'sol' }),
        token({ id: 'nep141:usdc', symbol: 'USDC', blockchain: 'near' }),
      ],
      originToken: token({
        id: '1cs_v1:sol:spl:abc',
        symbol: 'USDC',
        blockchain: 'sol',
      }),
    })

    expect(options[0]?.chainSlug).toBe('sol')
    expect(options[0]?.tokenId).toBe('1cs_v1:sol:spl:abc')
  })

  it('builds multi-network options for BTC-family tokens', () => {
    const options = buildWithdrawNetworkOptions({
      tokens: [
        token({
          id: 'nep141:btc.omft.near',
          symbol: 'BTC',
          blockchain: 'btc',
          decimals: 8,
        }),
        token({
          id: 'nep141:nbtc.bridge.near',
          symbol: 'BTC',
          blockchain: 'near',
          decimals: 8,
        }),
      ],
      originToken: token({
        id: 'nep141:btc.omft.near',
        symbol: 'BTC',
        blockchain: 'btc',
        decimals: 8,
      }),
    })

    expect(options.map((option) => option.chainSlug)).toEqual(['btc', 'near'])
    expect(options.map((option) => option.tokenId)).toEqual([
      'nep141:btc.omft.near',
      'nep141:nbtc.bridge.near',
    ])
  })

  it('keeps duplicate asset id options when routes differ by destination chain', () => {
    const options = buildWithdrawNetworkOptions({
      tokens: [
        token({
          id: 'nep141:xrp.omft.near',
          symbol: 'XRP',
          blockchain: 'xrp',
          decimals: 6,
        }),
        token({
          id: 'nep141:xrp.omft.near',
          symbol: 'XRP',
          blockchain: 'near',
          decimals: 6,
        }),
      ],
      originToken: token({
        id: 'nep141:xrp.omft.near',
        symbol: 'XRP',
        blockchain: 'xrp',
        decimals: 6,
      }),
    })

    expect(options).toEqual([
      expect.objectContaining({
        chainSlug: 'xrp',
        tokenId: 'nep141:xrp.omft.near',
      }),
      expect.objectContaining({
        chainSlug: 'near',
        tokenId: 'nep141:xrp.omft.near',
      }),
    ])
  })
})

describe('pickWithdrawDestination', () => {
  const options = [
    {
      chainSlug: 'xrp',
      chainLabel: 'XRP',
      chainAbbr: 'XRP',
      tokenId: 'nep141:xrp.omft.near',
    },
    {
      chainSlug: 'near',
      chainLabel: 'NEAR',
      chainAbbr: 'NEAR',
      tokenId: 'nep141:xrp.omft.near',
    },
  ]

  it('returns both destination asset and chain', () => {
    expect(
      pickWithdrawDestination({
        options,
        selectedChainSlug: 'near',
      }),
    ).toEqual({
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'near',
    })
  })
})

describe('pickWithdrawDestinationTokenId', () => {
  const options = [
    {
      chainSlug: 'sol',
      chainLabel: 'Solana',
      chainAbbr: 'SOL',
      tokenId: 'sol-id',
    },
    {
      chainSlug: 'near',
      chainLabel: 'NEAR',
      chainAbbr: 'NEAR',
      tokenId: 'near-id',
    },
  ]

  it('returns token id for selected chain', () => {
    expect(
      pickWithdrawDestinationTokenId({
        options,
        selectedChainSlug: 'near',
      }),
    ).toBe('near-id')
  })

  it('returns null when chain has no option', () => {
    expect(
      pickWithdrawDestinationTokenId({
        options,
        selectedChainSlug: 'eth',
      }),
    ).toBeNull()
  })
})
