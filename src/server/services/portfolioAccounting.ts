import type { Holding, PnLSummary } from '@/shared/domain/types'
import { formatBaseUnits } from '@/shared/domain/units'
import { formatNumber, formatUsd } from '@/shared/format'

import { getAppDb } from '@/server/db/appDb'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'

type TokenInfo = {
  id: string
  symbol: string
  decimals: number
  priceUsd: number | null
}

type Trade = {
  t: Date
  intentHash: string
  kind: 'BUY' | 'SELL'
  stablecoinMicroUsd: bigint
  assetId: string
  assetDeltaBase: bigint
}

const STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT'])

function parseBigIntOrZero(raw: string): bigint {
  try {
    if (!raw) return 0n
    // pikespeak numeric values come back as strings; ensure they are integer-like.
    if (raw.includes('.')) {
      const [whole = '0'] = raw.split('.')
      return BigInt(whole)
    }
    return BigInt(raw)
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

function safeNumber(raw: unknown): number | null {
  if (typeof raw !== 'number') return null
  if (!Number.isFinite(raw)) return null
  return raw
}

async function getTokenInfoById(): Promise<Map<string, TokenInfo>> {
  const tokens = await getOneClickTokenList()
  const out = new Map<string, TokenInfo>()

  for (const t of tokens) {
    out.set(t.assetId, {
      id: t.assetId,
      symbol: t.symbol,
      decimals: t.decimals,
      priceUsd: safeNumber(t.price),
    })
  }

  return out
}

function isStablecoinToken(info: TokenInfo | undefined): boolean {
  if (!info) return false
  return STABLECOIN_SYMBOLS.has(info.symbol.trim().toUpperCase())
}

function buildTrades(args: {
  rows: Array<{
    intent_hash: string | null
    token_id: string
    delta_base: string
    block_timestamp: string
  }>
  tokenInfoById: Map<string, TokenInfo>
}): Array<Trade> {
  const byIntent = new Map<
    string,
    Array<{
      tokenId: string
      deltaBase: bigint
      t: Date
    }>
  >()

  for (const r of args.rows) {
    const intentHash = r.intent_hash?.trim()
    if (!intentHash) continue

    const list = byIntent.get(intentHash) ?? []
    list.push({
      tokenId: r.token_id,
      deltaBase: parseBigIntOrZero(String(r.delta_base)),
      t: new Date(r.block_timestamp),
    })
    byIntent.set(intentHash, list)
  }

  const trades: Array<Trade> = []

  for (const [intentHash, items] of byIntent.entries()) {
    if (items.length < 2) continue
    const first = items[0]
    const t = items.reduce(
      (min, it) => (it.t.getTime() < min.getTime() ? it.t : min),
      first.t,
    )

    let stablecoinDelta = 0n
    const byToken = new Map<string, bigint>()
    for (const it of items) {
      const info = args.tokenInfoById.get(it.tokenId)
      if (isStablecoinToken(info)) {
        stablecoinDelta += it.deltaBase
      } else {
        byToken.set(it.tokenId, (byToken.get(it.tokenId) ?? 0n) + it.deltaBase)
      }
    }

    if (stablecoinDelta === 0n || byToken.size === 0) continue

    const kind: 'BUY' | 'SELL' = stablecoinDelta < 0n ? 'BUY' : 'SELL'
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

    const stablecoinAbs =
      stablecoinDelta < 0n ? -stablecoinDelta : stablecoinDelta

    trades.push({
      t,
      intentHash,
      kind,
      stablecoinMicroUsd: stablecoinAbs,
      assetId: bestTokenId,
      assetDeltaBase: assetDeltaAbs,
    })
  }

  trades.sort((a, b) => a.t.getTime() - b.t.getTime())
  return trades
}

export async function computePortfolioSnapshot(args: {
  intentsAccountId: string
}): Promise<{ holdings: Array<Holding>; pnl: PnLSummary }> {
  const db = getAppDb()

  const tokenInfoById = await getTokenInfoById()

  const rows = await db
    .selectFrom('ledger_entries')
    .select(['intent_hash', 'token_id', 'delta_base', 'block_timestamp'])
    .where('user_id', '=', args.intentsAccountId)
    .where('event_type', '=', 'TOKEN_DIFF')
    .orderBy('block_timestamp', 'asc')
    .execute()

  const trades = buildTrades({ rows, tokenInfoById })

  const positions = new Map<string, { qtyBase: bigint; costMicroUsd: bigint }>()

  let cashMicroUsd = 0n
  let realizedPnlMicroUsd = 0n

  for (const tr of trades) {
    if (tr.kind === 'BUY') {
      const p = positions.get(tr.assetId) ?? { qtyBase: 0n, costMicroUsd: 0n }
      p.qtyBase += tr.assetDeltaBase
      p.costMicroUsd += tr.stablecoinMicroUsd
      positions.set(tr.assetId, p)
      cashMicroUsd -= tr.stablecoinMicroUsd
      continue
    }

    // SELL
    const p = positions.get(tr.assetId) ?? { qtyBase: 0n, costMicroUsd: 0n }
    if (p.qtyBase <= 0n || p.costMicroUsd <= 0n) {
      cashMicroUsd += tr.stablecoinMicroUsd
      continue
    }

    const sellQty =
      tr.assetDeltaBase > p.qtyBase ? p.qtyBase : tr.assetDeltaBase
    if (sellQty <= 0n) {
      cashMicroUsd += tr.stablecoinMicroUsd
      continue
    }

    const costRemoved = (p.costMicroUsd * sellQty) / p.qtyBase
    p.qtyBase -= sellQty
    p.costMicroUsd -= costRemoved
    positions.set(tr.assetId, p)

    const proceeds = tr.stablecoinMicroUsd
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
      symbol: info?.symbol ?? assetId,
      amount: amountStr,
      avgCostUsd,
      valueUsd: formatUsd(itemValueUsd),
    })

    costBasisMicroUsd += p.costMicroUsd
  }

  // Positive stablecoin balance (treated as cash in the portfolio).
  if (cashMicroUsd > 0n) {
    const stableToken =
      Array.from(tokenInfoById.values()).find((t) => isStablecoinToken(t)) ??
      null
    const stableDecimals = stableToken?.decimals ?? 6

    const cashAmountStr = formatBaseUnits(cashMicroUsd, stableDecimals)
    const cashValueUsd = Number.parseFloat(cashAmountStr) || 0

    holdings.push({
      assetId: stableToken?.id ?? 'stablecoin',
      symbol: stableToken?.symbol ?? 'CASH',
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

  return { holdings, pnl }
}
