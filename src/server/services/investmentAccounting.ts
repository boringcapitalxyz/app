import { sql } from 'kysely'

import type { Investment } from '@/shared/domain/types'
import { formatBaseUnits } from '@/shared/domain/units'

import { getAppDb } from '@/server/db/appDb'
import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

const STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT'])

type TokenInfo = {
  symbol: string
  decimals: number
}

type LedgerAggregateRow = {
  order_id: string | null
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
    if (!trimmed) return 0n
    if (!/^-?\d+$/.test(trimmed)) return 0n
    return BigInt(trimmed)
  } catch {
    return 0n
  }
}

function parseDecimals(raw: number): number {
  if (!Number.isFinite(raw)) return 0
  const value = Math.trunc(raw)
  if (value < 0 || value > 36) return 0
  return value
}

function parseAmount(deltaBase: bigint, decimals: number): number {
  const amount = Number.parseFloat(formatBaseUnits(deltaBase, decimals))
  if (!Number.isFinite(amount)) return 0
  return amount
}

function normalizeInvestmentIds(
  investments: Array<Pick<Investment, 'id' | 'openOrderId' | 'closeOrderId'>>,
): Array<Pick<Investment, 'id' | 'openOrderId' | 'closeOrderId'>> {
  const seen = new Set<string>()
  const out: Array<Pick<Investment, 'id' | 'openOrderId' | 'closeOrderId'>> = []

  for (const investment of investments) {
    const id = investment.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      openOrderId: investment.openOrderId,
      closeOrderId: investment.closeOrderId,
    })
  }

  return out
}

async function getTokenInfoById(
  tokenIds: Array<string>,
): Promise<Map<string, TokenInfo>> {
  const uniqueTokenIds = Array.from(
    new Set(tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (uniqueTokenIds.length === 0) return new Map()

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Best-effort refresh only.
  }

  const registryByTokenId = await getV2TokenRegistryByIds(uniqueTokenIds)

  const out = new Map<string, TokenInfo>()
  for (const tokenId of uniqueTokenIds) {
    const registry = registryByTokenId.get(tokenId)
    out.set(tokenId, {
      symbol: registry?.symbol ?? tokenId,
      decimals: parseDecimals(registry?.decimals ?? 0),
    })
  }

  return out
}

function isStablecoin(tokenInfo: TokenInfo | undefined): boolean {
  if (!tokenInfo) return false
  return STABLECOIN_SYMBOLS.has(tokenInfo.symbol.trim().toUpperCase())
}

export async function computeInvestmentAccounting(args: {
  investments: Array<Pick<Investment, 'id' | 'openOrderId' | 'closeOrderId'>>
}): Promise<InvestmentAccountingSnapshot> {
  const investments = normalizeInvestmentIds(args.investments)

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

  const investmentIdByOrderId = new Map<string, string>()
  for (const investment of investments) {
    const openOrderId = investment.openOrderId?.trim()
    if (openOrderId) investmentIdByOrderId.set(openOrderId, investment.id)

    const closeOrderId = investment.closeOrderId?.trim()
    if (closeOrderId) investmentIdByOrderId.set(closeOrderId, investment.id)
  }

  if (investmentIdByOrderId.size === 0) {
    return {
      asOf: new Date(),
      byInvestmentId: zeroByInvestmentId,
    }
  }

  const orderIds = Array.from(investmentIdByOrderId.keys())
  const db = getAppDb()

  const rows = (await db
    .selectFrom('v2_ledger_transactions as tx')
    .innerJoin('v2_ledger_entries as e', 'e.ledger_transaction_id', 'tx.id')
    .select([
      'tx.order_id',
      'e.token_id',
      sql<string>`sum(e.delta_base)::text`.as('delta_base_sum'),
    ])
    .where('tx.order_id', 'in', orderIds)
    .groupBy(['tx.order_id', 'e.token_id'])
    .execute()) as Array<LedgerAggregateRow>

  const tokenIds = Array.from(
    new Set(rows.map((row) => row.token_id.trim()).filter(Boolean)),
  )

  const [tokenInfoById, markSnapshot] = await Promise.all([
    getTokenInfoById(tokenIds),
    getMarkPriceSnapshotByAssetId({
      assetIds: tokenIds,
      includeChange: false,
    }),
  ])

  const nonStableDeltaByInvestmentId = new Map<string, Map<string, bigint>>()
  const stableCashByInvestmentId = new Map<string, StableCashFlow>()

  for (const row of rows) {
    const orderId = row.order_id?.trim()
    if (!orderId) continue
    const investmentId = investmentIdByOrderId.get(orderId)
    if (!investmentId) continue
    const tokenId = row.token_id.trim()
    if (!tokenId) continue
    const deltaBase = parseBigIntOrZero(row.delta_base_sum)
    if (deltaBase === 0n) continue

    const tokenInfo = tokenInfoById.get(tokenId)
    const decimals = tokenInfo?.decimals ?? 0
    if (isStablecoin(tokenInfo)) {
      const amount = parseAmount(deltaBase, decimals)
      const stableCash = stableCashByInvestmentId.get(investmentId) ?? {
        investedUsd: 0,
        proceedsUsd: 0,
      }

      if (amount < 0) stableCash.investedUsd += -amount
      if (amount > 0) stableCash.proceedsUsd += amount

      stableCashByInvestmentId.set(investmentId, stableCash)
      continue
    }

    const byToken = nonStableDeltaByInvestmentId.get(investmentId) ?? new Map()
    byToken.set(tokenId, (byToken.get(tokenId) ?? 0n) + deltaBase)
    nonStableDeltaByInvestmentId.set(investmentId, byToken)
  }

  const byInvestmentId = new Map<string, InvestmentAccountingRow>()

  for (const investment of investments) {
    const byToken = nonStableDeltaByInvestmentId.get(investment.id) ?? new Map()
    const stableCash = stableCashByInvestmentId.get(investment.id) ?? {
      investedUsd: 0,
      proceedsUsd: 0,
    }

    const investedUsd = stableCash.investedUsd
    const proceedsUsd = stableCash.proceedsUsd
    let markValueUsd = 0
    const holdingsByAssetId: Record<string, string> = {}

    for (const [tokenId, deltaBase] of byToken.entries()) {
      const tokenInfo = tokenInfoById.get(tokenId)
      const decimals = tokenInfo?.decimals ?? 0
      const amount = parseAmount(deltaBase, decimals)

      if (deltaBase !== 0n) {
        holdingsByAssetId[tokenId] = formatBaseUnits(deltaBase, decimals)
      }

      const markPrice = markSnapshot.pricesByAssetId[tokenId]?.priceUsd
      if (typeof markPrice !== 'number' || !Number.isFinite(markPrice)) continue
      markValueUsd += amount * markPrice
    }

    const currentValueUsd = proceedsUsd + markValueUsd
    const pnlUsd = currentValueUsd - investedUsd
    const pnlPct = investedUsd > 0 ? (pnlUsd / investedUsd) * 100 : 0

    byInvestmentId.set(investment.id, {
      investmentId: investment.id,
      investedUsd,
      proceedsUsd,
      currentValueUsd,
      pnlUsd,
      pnlPct,
      holdingsByAssetId,
    })
  }

  for (const [investmentId, zero] of zeroByInvestmentId.entries()) {
    if (!byInvestmentId.has(investmentId)) {
      byInvestmentId.set(investmentId, zero)
    }
  }

  return {
    asOf: markSnapshot.asOf,
    byInvestmentId,
  }
}
