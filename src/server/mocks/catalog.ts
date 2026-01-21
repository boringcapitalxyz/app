import type { Basket, Token } from '@/shared/domain/types'

export const mockFundingTokens: Array<Token> = [
  {
    id: 'nep141:wrap.near',
    symbol: 'wNEAR',
    name: 'Wrapped NEAR',
    decimals: 24,
  },
  {
    id: 'nep141:usdc.omft.near',
    symbol: 'USDC',
    name: 'USD Coin (OmniBridge)',
    decimals: 6,
  },
]

export const mockBaskets: Array<Basket> = [
  {
    id: 'btc-eth-70-30',
    name: 'BTC/ETH 70/30',
    description: 'A simple blue-chip basket.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:btc.omft.near', weightBps: 7000 },
      { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
    ],
  },
  {
    id: 'near-ecosystem',
    name: 'NEAR Ecosystem',
    description: 'A NEAR-leaning basket.',
    riskTag: 'high',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:wrap.near', weightBps: 6000 },
      { assetId: 'nep141:token.sweat', weightBps: 2000 },
      {
        assetId:
          'nep141:aaaaaa20d9e0e2461697782ef11675f668207961.factory.bridge.near',
        weightBps: 2000,
      },
    ],
  },
]
