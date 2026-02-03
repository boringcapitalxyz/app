import type { Basket } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import { getServerEnv } from '@/server/env'
import { clampInt } from '@/server/utils/numbers'

export type BasketPageConfig = {
  compareDays: number
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
}

const DEFAULT_PAGE_CONFIG: BasketPageConfig = {
  compareDays: 365,
  defaultSpendAmount: '0',
  defaultSlippageBps: 50,
}

const SEED_BASKETS: Array<{ basket: Basket; pageConfig: BasketPageConfig }> = [
  {
    basket: {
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
    pageConfig: DEFAULT_PAGE_CONFIG,
  },
  {
    basket: {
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
    pageConfig: DEFAULT_PAGE_CONFIG,
  },
  {
    basket: {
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
    pageConfig: DEFAULT_PAGE_CONFIG,
  },
]

function shouldUseInMemoryBasketStore(): boolean {
  // E2E runs should never depend on a real database.
  if (import.meta.env.MODE === 'e2e' || import.meta.env.MODE === 'e2e-mainnet')
    return true

  const env = getServerEnv()
  return !env.APP_DATABASE_URL
}

function parseBenchmarkIds(raw: unknown): Array<string> {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string' && v.length > 0)
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      )
    } catch {
      return []
    }
  }
  return []
}

function rowToPageConfig(row: {
  compare_days: number
  default_funding_token_id: string | null
  default_spend_amount: string
  default_slippage_bps: number
}): BasketPageConfig {
  return {
    compareDays: clampInt(
      row.compare_days,
      1,
      365,
      DEFAULT_PAGE_CONFIG.compareDays,
    ),
    defaultFundingTokenId: row.default_funding_token_id ?? undefined,
    defaultSpendAmount:
      typeof row.default_spend_amount === 'string'
        ? row.default_spend_amount
        : DEFAULT_PAGE_CONFIG.defaultSpendAmount,
    defaultSlippageBps: clampInt(
      row.default_slippage_bps,
      0,
      2000,
      DEFAULT_PAGE_CONFIG.defaultSlippageBps,
    ),
  }
}

export async function listBaskets(): Promise<Array<Basket>> {
  if (shouldUseInMemoryBasketStore()) {
    return SEED_BASKETS.map((b) => b.basket)
  }

  const db = getAppDb()

  const basketRows = await db.selectFrom('baskets').selectAll().execute()
  if (basketRows.length === 0) return []

  const basketIds = basketRows.map((b) => b.id)

  const componentRows = await db
    .selectFrom('basket_components')
    .selectAll()
    .where('basket_id', 'in', basketIds)
    .orderBy('sort_order', 'asc')
    .execute()

  const componentsByBasketId = new Map<
    string,
    Array<{ assetId: string; weightBps: number }>
  >()
  for (const row of componentRows) {
    const list = componentsByBasketId.get(row.basket_id) ?? []
    list.push({ assetId: row.asset_id, weightBps: row.weight_bps })
    componentsByBasketId.set(row.basket_id, list)
  }

  return basketRows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    riskTag: row.risk_tag,
    benchmarkIds: parseBenchmarkIds(row.benchmark_ids),
    components: componentsByBasketId.get(row.id) ?? [],
  }))
}

export async function getBasketById(
  basketId: string,
): Promise<{ basket: Basket; pageConfig: BasketPageConfig } | null> {
  if (shouldUseInMemoryBasketStore()) {
    const found = SEED_BASKETS.find((b) => b.basket.id === basketId)
    return found ?? null
  }

  const db = getAppDb()

  const row = await db
    .selectFrom('baskets')
    .selectAll()
    .where('id', '=', basketId)
    .executeTakeFirst()
  if (!row) return null

  const components = await db
    .selectFrom('basket_components')
    .selectAll()
    .where('basket_id', '=', basketId)
    .orderBy('sort_order', 'asc')
    .execute()

  const basket: Basket = {
    id: row.id,
    name: row.name,
    description: row.description,
    riskTag: row.risk_tag,
    benchmarkIds: parseBenchmarkIds(row.benchmark_ids),
    components: components.map((c) => ({
      assetId: c.asset_id,
      weightBps: c.weight_bps,
    })),
  }

  return { basket, pageConfig: rowToPageConfig(row) }
}
