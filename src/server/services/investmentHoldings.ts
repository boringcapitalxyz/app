import { sql } from 'kysely'

import { formatBaseUnits } from '@/shared/domain/units'
import { getAppDb } from '@/server/db/appDb'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

type LedgerHoldingRow = {
  investment_id: string
  kind: string
  token_id: string
  delta_base_sum: string
}

export type InvestmentHolding = {
  assetId: string
  symbol: string
  icon?: string
  decimals: number
  amountBase: bigint
  amountFormatted: string
  markPriceUsd?: number
  valueUsd: number | null
}

export type InvestmentHoldingsSnapshot = {
  investmentId: string
  asOf: Date
  holdings: Array<InvestmentHolding>
  holdingsByAssetId: Map<string, InvestmentHolding>
  totalValueUsd: number
}

function parseBigIntOrZero(raw: string): bigint {
  try {
    const trimmed = raw.trim()
    if (!trimmed || !/^-?\d+$/.test(trimmed)) return 0n
    return BigInt(trimmed)
  } catch {
    return 0n
  }
}

function parseDecimals(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0
  const value = Math.trunc(raw)
  if (value < 0 || value > 36) return 0
  return value
}

function toNumber(value: string): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function sortHoldings(a: InvestmentHolding, b: InvestmentHolding): number {
  const aValue = a.valueUsd ?? Number.NEGATIVE_INFINITY
  const bValue = b.valueUsd ?? Number.NEGATIVE_INFINITY
  if (aValue !== bValue) return bValue - aValue
  if (a.symbol !== b.symbol) return a.symbol.localeCompare(b.symbol)
  return a.assetId.localeCompare(b.assetId)
}

export async function getInvestmentHoldingsByInvestmentId(args: {
  investmentIds: Array<string>
}): Promise<Map<string, InvestmentHoldingsSnapshot>> {
  const investmentIds = Array.from(
    new Set(args.investmentIds.map((value) => value.trim()).filter(Boolean)),
  )

  const out = new Map<string, InvestmentHoldingsSnapshot>()
  if (investmentIds.length === 0) return out

  const db = getAppDb()
  const rows = (await db
    .selectFrom('bucket_orders as bo')
    .innerJoin('v2_ledger_transactions as tx', 'tx.order_id', 'bo.id')
    .innerJoin('v2_ledger_entries as e', 'e.ledger_transaction_id', 'tx.id')
    .select([
      'bo.investment_id',
      'bo.kind',
      'e.token_id',
      sql<string>`sum(e.delta_base)::text`.as('delta_base_sum'),
    ])
    .where('bo.investment_id', 'in', investmentIds)
    .where('bo.status', '=', 'SUCCESS')
    .groupBy(['bo.investment_id', 'bo.kind', 'e.token_id'])
    .execute()) as Array<LedgerHoldingRow>

  const rawTokenIds = Array.from(
    new Set(rows.map((row) => row.token_id.trim()).filter(Boolean)),
  )
  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(rawTokenIds)

  const baseByInvestmentId = new Map<string, Map<string, bigint>>()
  for (const row of rows) {
    const investmentId = row.investment_id.trim()
    if (!investmentId) continue
    const rawTokenId = row.token_id.trim()
    if (!rawTokenId) continue

    const canonicalTokenId = canonicalByAssetId.get(rawTokenId) ?? rawTokenId
    const deltaBase = parseBigIntOrZero(row.delta_base_sum)
    const normalizedKind = row.kind.trim().toUpperCase()
    const isExternalFundingFlow = normalizedKind === 'INVEST' && deltaBase < 0n
    if (isExternalFundingFlow) continue
    if (deltaBase === 0n) continue

    const byAssetId = baseByInvestmentId.get(investmentId) ?? new Map()
    byAssetId.set(
      canonicalTokenId,
      (byAssetId.get(canonicalTokenId) ?? 0n) + deltaBase,
    )
    baseByInvestmentId.set(investmentId, byAssetId)
  }

  const canonicalTokenIds = Array.from(
    new Set(
      Array.from(baseByInvestmentId.values()).flatMap((byAssetId) =>
        Array.from(byAssetId.keys()),
      ),
    ),
  )

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Best-effort refresh only.
  }

  const [registryById, displayById, markSnapshot] = await Promise.all([
    getV2TokenRegistryByIds(canonicalTokenIds),
    getTokenDisplayByAssetIds(canonicalTokenIds),
    getMarkPriceSnapshotByAssetId({
      assetIds: canonicalTokenIds,
      includeChange: false,
    }),
  ])

  for (const investmentId of investmentIds) {
    const byAssetId = baseByInvestmentId.get(investmentId) ?? new Map()
    const holdings: Array<InvestmentHolding> = []
    let totalValueUsd = 0

    for (const [assetId, amountBase] of byAssetId.entries()) {
      if (amountBase === 0n) continue

      const registry = registryById.get(assetId)
      const display = displayById.get(assetId)
      const decimals = parseDecimals(registry?.decimals)
      const amountFormatted = formatBaseUnits(amountBase, decimals)
      const amount = toNumber(amountFormatted)
      const markPriceUsd = markSnapshot.pricesByAssetId[assetId]?.priceUsd
      const valueUsd =
        amount === null || typeof markPriceUsd !== 'number'
          ? null
          : amount * markPriceUsd

      if (typeof valueUsd === 'number' && Number.isFinite(valueUsd)) {
        totalValueUsd += valueUsd
      }

      holdings.push({
        assetId,
        symbol: display?.symbol ?? registry?.symbol ?? assetId,
        ...(display?.icon ? { icon: display.icon } : {}),
        decimals,
        amountBase,
        amountFormatted,
        ...(typeof markPriceUsd === 'number' && Number.isFinite(markPriceUsd)
          ? { markPriceUsd }
          : {}),
        valueUsd,
      })
    }

    holdings.sort(sortHoldings)
    out.set(investmentId, {
      investmentId,
      asOf: markSnapshot.asOf,
      holdings,
      holdingsByAssetId: new Map(
        holdings.map((holding) => [holding.assetId, holding] as const),
      ),
      totalValueUsd,
    })
  }

  return out
}

export async function getInvestmentHoldings(args: {
  investmentId: string
}): Promise<InvestmentHoldingsSnapshot> {
  const snapshots = await getInvestmentHoldingsByInvestmentId({
    investmentIds: [args.investmentId],
  })

  return (
    snapshots.get(args.investmentId) ?? {
      investmentId: args.investmentId,
      asOf: new Date(),
      holdings: [],
      holdingsByAssetId: new Map(),
      totalValueUsd: 0,
    }
  )
}
