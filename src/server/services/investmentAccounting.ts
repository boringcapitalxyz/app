import { sql } from 'kysely'

import type { Investment } from '@/shared/domain/types'
import { formatBaseUnits } from '@/shared/domain/units'
import { getAppDb } from '@/server/db/appDb'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getInvestmentHoldingsByInvestmentId } from '@/server/services/investmentHoldings'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

const STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT'])

type StableCashFlowRow = {
  investment_id: string
  kind: string
  token_id: string
  delta_base_sum: string
}

type StableCashFlow = {
  investedUsd: number
  proceedsUsd: number
}

export type InvestmentAccountingRow = {
  investmentId: string
  investedUsd: number
  proceedsUsd: number
  currentValueUsd: number
  pnlUsd: number
  pnlPct: number
  holdingsByAssetId: Record<string, string>
}

export type InvestmentAccountingSnapshot = {
  asOf: Date
  byInvestmentId: Map<string, InvestmentAccountingRow>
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

function parseAmount(deltaBase: bigint, decimals: number): number {
  const amount = Number.parseFloat(formatBaseUnits(deltaBase, decimals))
  if (!Number.isFinite(amount)) return 0
  return amount
}

function normalizeInvestments(
  investments: Array<Pick<Investment, 'id'>>,
): Array<Pick<Investment, 'id'>> {
  const seen = new Set<string>()
  const out: Array<Pick<Investment, 'id'>> = []

  for (const investment of investments) {
    const id = investment.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({ id })
  }

  return out
}

function isStablecoin(symbol: string | undefined): boolean {
  if (typeof symbol !== 'string') return false
  return STABLECOIN_SYMBOLS.has(symbol.trim().toUpperCase())
}

async function getStableCashFlowsByInvestmentId(args: {
  investmentIds: Array<string>
}): Promise<Map<string, StableCashFlow>> {
  const investmentIds = Array.from(
    new Set(args.investmentIds.map((value) => value.trim()).filter(Boolean)),
  )
  if (investmentIds.length === 0) return new Map()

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
    .execute()) as Array<StableCashFlowRow>

  const rawTokenIds = Array.from(
    new Set(rows.map((row) => row.token_id.trim()).filter(Boolean)),
  )
  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(rawTokenIds)
  const canonicalTokenIds = Array.from(
    new Set(
      rawTokenIds.map((tokenId) => canonicalByAssetId.get(tokenId) ?? tokenId),
    ),
  )

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Best-effort refresh only.
  }

  const registryById = await getV2TokenRegistryByIds(canonicalTokenIds)
  const out = new Map<string, StableCashFlow>()

  for (const row of rows) {
    const investmentId = row.investment_id.trim()
    const rawTokenId = row.token_id.trim()
    if (!investmentId || !rawTokenId) continue

    const tokenId = canonicalByAssetId.get(rawTokenId) ?? rawTokenId
    const registry = registryById.get(tokenId)
    if (!isStablecoin(registry?.symbol)) continue

    const amount = parseAmount(
      parseBigIntOrZero(row.delta_base_sum),
      parseDecimals(registry?.decimals),
    )
    if (amount === 0) continue

    const stableCash = out.get(investmentId) ?? {
      investedUsd: 0,
      proceedsUsd: 0,
    }
    if (row.kind === 'INVEST' && amount < 0) {
      stableCash.investedUsd += -amount
    }
    if (row.kind === 'EXIT' && amount > 0) {
      stableCash.proceedsUsd += amount
    }
    out.set(investmentId, stableCash)
  }

  return out
}

export async function computeInvestmentAccounting(args: {
  investments: Array<Pick<Investment, 'id'>>
}): Promise<InvestmentAccountingSnapshot> {
  const investments = normalizeInvestments(args.investments)

  const zeroByInvestmentId = new Map<string, InvestmentAccountingRow>()
  for (const investment of investments) {
    zeroByInvestmentId.set(investment.id, {
      investmentId: investment.id,
      investedUsd: 0,
      proceedsUsd: 0,
      currentValueUsd: 0,
      pnlUsd: 0,
      pnlPct: 0,
      holdingsByAssetId: {},
    })
  }

  if (investments.length === 0) {
    return {
      asOf: new Date(),
      byInvestmentId: zeroByInvestmentId,
    }
  }

  const investmentIds = investments.map((investment) => investment.id)
  const [holdingsByInvestmentId, stableCashByInvestmentId] = await Promise.all([
    getInvestmentHoldingsByInvestmentId({ investmentIds }),
    getStableCashFlowsByInvestmentId({ investmentIds }),
  ])

  const asOf =
    Array.from(holdingsByInvestmentId.values())[0]?.asOf ?? new Date()
  const byInvestmentId = new Map<string, InvestmentAccountingRow>()

  for (const investment of investments) {
    const holdingsSnapshot = holdingsByInvestmentId.get(investment.id)
    const stableCash = stableCashByInvestmentId.get(investment.id) ?? {
      investedUsd: 0,
      proceedsUsd: 0,
    }
    const holdingsByAssetId = Object.fromEntries(
      (holdingsSnapshot?.holdings ?? []).map((holding) => [
        holding.assetId,
        holding.amountFormatted,
      ]),
    )
    const currentValueUsd = holdingsSnapshot?.totalValueUsd ?? 0
    const pnlUsd = currentValueUsd - stableCash.investedUsd
    const pnlPct =
      stableCash.investedUsd > 0 ? (pnlUsd / stableCash.investedUsd) * 100 : 0

    byInvestmentId.set(investment.id, {
      investmentId: investment.id,
      investedUsd: stableCash.investedUsd,
      proceedsUsd: stableCash.proceedsUsd,
      currentValueUsd,
      pnlUsd,
      pnlPct,
      holdingsByAssetId,
    })
  }

  return {
    asOf,
    byInvestmentId,
  }
}
