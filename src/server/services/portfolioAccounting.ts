import type { Holding, PnLSummary } from '@/shared/domain/types'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
import { formatBaseUnits } from '@/shared/domain/units'
import { formatNumber, formatUsd } from '@/shared/format'

import { getAppDb } from '@/server/db/appDb'
import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

type TokenInfo = {
  id: string
  symbol: string
  decimals: number
  priceUsd: number | null
}

type Trade = {
  t: Date
  kind: 'BUY' | 'SELL'
  stablecoinMicroUsd: bigint
  assetId: string
  assetDeltaBase: bigint
}

const STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT'])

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

function formatUsdFromMicro(microUsd: bigint): string {
  const isNegative = microUsd < 0n
  const n = isNegative ? -microUsd : microUsd
  const cents = n / 10_000n
  const whole = cents / 100n
  const frac = (cents % 100n).toString().padStart(2, '0')
  const out = `${whole}.${frac}`
  return isNegative ? `-${out}` : out
}

function parseDecimals(raw: number): number {
  if (!Number.isFinite(raw)) return 0
  const value = Math.trunc(raw)
  if (value < 0 || value > 36) return 0
  return value
}

function isStablecoinToken(info: TokenInfo | undefined): boolean {
  if (!info) return false
  return STABLECOIN_SYMBOLS.has(info.symbol.trim().toUpperCase())
}

function toMicroUsdFromBase(deltaBase: bigint, decimals: number): bigint {
  const precision = 10n ** BigInt(Math.max(0, decimals))
  return (deltaBase * 1_000_000n) / precision
}

async function getTokenInfoById(
  tokenIds: Array<string>,
): Promise<{ tokenInfoById: Map<string, TokenInfo>; asOf: Date }> {
  const uniqueIds = Array.from(
    new Set(tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (uniqueIds.length === 0) {
    return {
      tokenInfoById: new Map(),
      asOf: new Date(),
    }
  }

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Best-effort refresh only.
  }

  const [registryById, markPriceSnapshot] = await Promise.all([
    getV2TokenRegistryByIds(uniqueIds),
    getMarkPriceSnapshotByAssetId({
      assetIds: uniqueIds,
      includeChange: false,
    }),
  ])

  const out = new Map<string, TokenInfo>()

  for (const tokenId of uniqueIds) {
    const registry = registryById.get(tokenId)
    const markPrice = markPriceSnapshot.pricesByAssetId[tokenId]
    out.set(tokenId, {
      id: tokenId,
      symbol: resolveDisplayTokenSymbol({
        assetId: tokenId,
        symbol: registry?.symbol,
      }),
      decimals: parseDecimals(registry?.decimals ?? 0),
      priceUsd:
        typeof markPrice?.priceUsd === 'number' &&
        Number.isFinite(markPrice.priceUsd)
          ? markPrice.priceUsd
          : null,
    })
  }

  return {
    tokenInfoById: out,
    asOf: markPriceSnapshot.asOf,
  }
}

function buildTrades(args: {
  rows: Array<{
    tx_id: string
    occurred_at: string
    token_id: string
    delta_base: string
  }>
  tokenInfoById: Map<string, TokenInfo>
}): Array<Trade> {
  const byTransaction = new Map<
    string,
    {
      t: Date
      entries: Array<{ tokenId: string; deltaBase: bigint }>
    }
  >()

  for (const row of args.rows) {
    const t = new Date(row.occurred_at)
    if (!Number.isFinite(t.getTime())) continue

    const record = byTransaction.get(row.tx_id) ?? { t, entries: [] }
    if (t.getTime() < record.t.getTime()) {
      record.t = t
    }

    record.entries.push({
      tokenId: row.token_id,
      deltaBase: parseBigIntOrZero(row.delta_base),
    })

    byTransaction.set(row.tx_id, record)
  }

  const trades: Array<Trade> = []

  for (const [, tx] of byTransaction.entries()) {
    let stablecoinMicroUsdSigned = 0n
    const byToken = new Map<string, bigint>()

    for (const entry of tx.entries) {
      const info = args.tokenInfoById.get(entry.tokenId)
      if (isStablecoinToken(info)) {
        const decimals = info?.decimals ?? 6
        stablecoinMicroUsdSigned += toMicroUsdFromBase(
          entry.deltaBase,
          decimals,
        )
      } else {
        byToken.set(
          entry.tokenId,
          (byToken.get(entry.tokenId) ?? 0n) + entry.deltaBase,
        )
      }
    }

    if (stablecoinMicroUsdSigned === 0n || byToken.size === 0) continue

    const kind: 'BUY' | 'SELL' = stablecoinMicroUsdSigned < 0n ? 'BUY' : 'SELL'
    const wantedSign = kind === 'BUY' ? 1 : -1

    let bestTokenId: string | null = null
    let bestAbs = 0n

    for (const [tokenId, delta] of byToken.entries()) {
      const sign = delta === 0n ? 0 : delta > 0n ? 1 : -1
      if (sign !== wantedSign) continue

      const abs = delta < 0n ? -delta : delta
      if (abs > bestAbs) {
        bestAbs = abs
        bestTokenId = tokenId
      }
    }

    if (!bestTokenId) continue

    const assetDelta = byToken.get(bestTokenId) ?? 0n
    const assetDeltaAbs = assetDelta < 0n ? -assetDelta : assetDelta
    if (assetDeltaAbs <= 0n) continue

    const stablecoinMicroUsdAbs =
      stablecoinMicroUsdSigned < 0n
        ? -stablecoinMicroUsdSigned
        : stablecoinMicroUsdSigned

    trades.push({
      t: tx.t,
      kind,
      stablecoinMicroUsd: stablecoinMicroUsdAbs,
      assetId: bestTokenId,
      assetDeltaBase: assetDeltaAbs,
    })
  }

  trades.sort((a, b) => a.t.getTime() - b.t.getTime())
  return trades
}

export async function computePortfolioSnapshot(args: {
  intentsAccountId: string
}): Promise<{ holdings: Array<Holding>; pnl: PnLSummary; asOf: Date }> {
  const db = getAppDb()

  const rows = await db
    .selectFrom('v2_ledger_transactions as tx')
    .innerJoin('v2_ledger_entries as e', 'e.ledger_transaction_id', 'tx.id')
    .select(['tx.id as tx_id', 'tx.occurred_at', 'e.token_id', 'e.delta_base'])
    .where('tx.user_id', '=', args.intentsAccountId)
    .orderBy('tx.occurred_at', 'asc')
    .execute()

  const { tokenInfoById, asOf } = await getTokenInfoById(
    rows.map((row) => row.token_id),
  )
  const trades = buildTrades({ rows, tokenInfoById })

  const positions = new Map<string, { qtyBase: bigint; costMicroUsd: bigint }>()

  let cashMicroUsd = 0n
  let realizedPnlMicroUsd = 0n

  for (const trade of trades) {
    if (trade.kind === 'BUY') {
      const p = positions.get(trade.assetId) ?? {
        qtyBase: 0n,
        costMicroUsd: 0n,
      }
      p.qtyBase += trade.assetDeltaBase
      p.costMicroUsd += trade.stablecoinMicroUsd
      positions.set(trade.assetId, p)
      cashMicroUsd -= trade.stablecoinMicroUsd
      continue
    }

    const p = positions.get(trade.assetId) ?? { qtyBase: 0n, costMicroUsd: 0n }
    if (p.qtyBase <= 0n || p.costMicroUsd <= 0n) {
      cashMicroUsd += trade.stablecoinMicroUsd
      continue
    }

    const sellQty =
      trade.assetDeltaBase > p.qtyBase ? p.qtyBase : trade.assetDeltaBase

    if (sellQty <= 0n) {
      cashMicroUsd += trade.stablecoinMicroUsd
      continue
    }

    const costRemoved = (p.costMicroUsd * sellQty) / p.qtyBase
    p.qtyBase -= sellQty
    p.costMicroUsd -= costRemoved
    positions.set(trade.assetId, p)

    const proceeds = trade.stablecoinMicroUsd
    realizedPnlMicroUsd += proceeds - costRemoved
    cashMicroUsd += proceeds
  }

  const holdings: Array<Holding> = []
  let costBasisMicroUsd = 0n
  let valueUsd = 0

  for (const [assetId, p] of positions.entries()) {
    if (p.qtyBase <= 0n) continue

    const info = tokenInfoById.get(assetId)
    const decimals = info?.decimals ?? 0
    const amountStr = formatBaseUnits(p.qtyBase, decimals)

    const avgCostMicroPerToken =
      p.qtyBase > 0n
        ? (p.costMicroUsd * 10n ** BigInt(decimals)) / p.qtyBase
        : 0n
    const avgCostUsd = formatUsdFromMicro(avgCostMicroPerToken)

    const price = info?.priceUsd ?? null
    const qtyNumber = Number.parseFloat(amountStr)
    const itemValueUsd =
      price !== null && Number.isFinite(qtyNumber) ? qtyNumber * price : 0

    valueUsd += itemValueUsd

    holdings.push({
      assetId,
      symbol: resolveDisplayTokenSymbol({
        assetId,
        symbol: info?.symbol,
      }),
      amount: amountStr,
      avgCostUsd,
      valueUsd: formatUsd(itemValueUsd),
    })

    costBasisMicroUsd += p.costMicroUsd
  }

  if (cashMicroUsd > 0n) {
    const stableToken =
      Array.from(tokenInfoById.values()).find((token) =>
        isStablecoinToken(token),
      ) ?? null

    const stableDecimals = stableToken?.decimals ?? 6
    const cashAmountStr = formatBaseUnits(cashMicroUsd, stableDecimals)
    const cashValueUsd = Number.parseFloat(cashAmountStr) || 0

    holdings.push({
      assetId: stableToken?.id ?? 'stablecoin',
      symbol: resolveDisplayTokenSymbol({
        assetId: stableToken?.id ?? 'stablecoin',
        symbol: stableToken?.symbol ?? 'CASH',
      }),
      amount: cashAmountStr,
      avgCostUsd: '1.00',
      valueUsd: formatUsd(cashValueUsd),
    })

    costBasisMicroUsd += cashMicroUsd
    valueUsd += cashValueUsd
  }

  holdings.sort((a, b) => b.assetId.localeCompare(a.assetId))

  const costBasisUsdNumber = Number.parseFloat(
    formatUsdFromMicro(costBasisMicroUsd),
  )
  const pnlUsdNumber = valueUsd - costBasisUsdNumber
  const pnlPctNumber =
    costBasisUsdNumber > 0 ? (pnlUsdNumber / costBasisUsdNumber) * 100 : 0

  const pnl: PnLSummary = {
    costBasisUsd: formatNumber(costBasisUsdNumber, 2),
    valueUsd: formatUsd(valueUsd),
    pnlUsd: formatUsd(pnlUsdNumber),
    pnlPct: formatNumber(pnlPctNumber, 2),
  }

  if (realizedPnlMicroUsd !== 0n) {
    // Computed for parity with prior accounting flow; currently not surfaced.
    void realizedPnlMicroUsd
  }

  return { holdings, pnl, asOf }
}
