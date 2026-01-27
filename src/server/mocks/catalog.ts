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
]

export type BasketPageCatalogConfig = {
  compareDays?: number
  defaultFundingTokenId?: string
  defaultSpendAmount?: string
  defaultSlippageBps?: number
}

const DEFAULT_COMPARE_DAYS = 365
const DEFAULT_SPEND_AMOUNT = '0'
const DEFAULT_SLIPPAGE_BPS = 50

const basketPageCatalogConfigById: Record<string, BasketPageCatalogConfig> = {}

export function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
) {
  if (typeof value !== 'number') return fallback
  if (!Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

export function getBasketPageCatalogConfig(
  basketId: string,
): Required<Omit<BasketPageCatalogConfig, 'defaultFundingTokenId'>> &
  Pick<BasketPageCatalogConfig, 'defaultFundingTokenId'> {
  const cfg = basketPageCatalogConfigById[basketId] ?? {}

  return {
    compareDays: clampInt(cfg.compareDays, 1, 365, DEFAULT_COMPARE_DAYS),
    defaultFundingTokenId: cfg.defaultFundingTokenId,
    defaultSpendAmount:
      typeof cfg.defaultSpendAmount === 'string'
        ? cfg.defaultSpendAmount
        : DEFAULT_SPEND_AMOUNT,
    defaultSlippageBps: clampInt(
      cfg.defaultSlippageBps,
      0,
      2000,
      DEFAULT_SLIPPAGE_BPS,
    ),
  }
}
