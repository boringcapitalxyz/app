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
    id: 'left-curve',
    name: 'Left-curve',
    description: 'Blue-chip majors for the simple investor.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:btc.omft.near', weightBps: 7000 },
      { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
    ],
  },
  {
    id: 'privacy',
    name: 'Privacy',
    description: 'Privacy-focused assets for the security-minded.',
    riskTag: 'high',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:zec.omft.near', weightBps: 6700 },
      { assetId: 'nep141:wrap.near', weightBps: 3300 },
    ],
  },
  {
    id: 'most-traded',
    name: 'Most-traded',
    description: 'High-volume assets dominating exchange activity.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:btc.omft.near', weightBps: 3000 },
      { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
      { assetId: 'nep141:sol.omft.near', weightBps: 2000 },
      { assetId: 'nep141:xrp.omft.near', weightBps: 2000 },
    ],
  },
  {
    id: 'multi-cycle-survivors',
    name: 'Multi-cycle Survivors',
    description: 'Protocols that have weathered multiple market cycles.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:wrap.near', weightBps: 1700 },
      { assetId: 'nep141:aptos.omft.near', weightBps: 1700 },
      {
        assetId:
          'nep141:arb-0x912ce59144191c1204e64559fe8253a0e49e6548.omft.near',
        weightBps: 1700,
      },
      { assetId: 'nep141:tron.omft.near', weightBps: 1700 },
      { assetId: 'nep141:pol.omft.near', weightBps: 1600 },
      {
        assetId: 'nep245:v2_1.omni.hot.tg:10_vlaist9kfugkpw5cd3vssynybo7',
        weightBps: 1600,
      },
    ],
  },
  {
    id: 'supercycle-meme',
    name: 'Supercycle/Meme',
    description: 'High-risk meme assets for the degen investor.',
    riskTag: 'degen',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:doge.omft.near', weightBps: 5000 },
      {
        assetId:
          'nep141:eth-0x6982508145454ce325ddbe47a25d4ec3d2311933.omft.near',
        weightBps: 5000,
      },
    ],
  },
  {
    id: 'near-maxi',
    name: 'NEAR Maxi',
    description: 'All-in on the NEAR ecosystem.',
    riskTag: 'high',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
    components: [
      { assetId: 'nep141:wrap.near', weightBps: 5000 },
      { assetId: 'nep141:token.rhealab.near', weightBps: 3000 },
      { assetId: 'nep141:blackdragon.tkn.near', weightBps: 1000 },
      { assetId: 'nep141:token.0xshitzu.near', weightBps: 1000 },
    ],
  },
]
