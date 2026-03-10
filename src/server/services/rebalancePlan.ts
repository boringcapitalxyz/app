import type {
  RebalancePreviewAssetSummary,
  RebalancePreviewLeg,
  RebalancePreviewSkippedLeg,
} from './orderLifecycle.types'
import type { Investment } from '@/shared/domain/types'
import { formatBaseUnits } from '@/shared/domain/units'
import { createAppError } from '@/server/lib/errors/appError'
import { getBucketById } from '@/server/store/buckets'
import { getInvestmentById } from '@/server/store/investments'
import { getInvestmentHoldings } from '@/server/services/investmentHoldings'
import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

export const MIN_REBALANCE_DRIFT_USD = 5
export const MIN_REBALANCE_LEG_USD = 2
export const MAX_REBALANCE_LEGS = 8

type AssetMeta = {
  assetId: string
  symbol: string
  icon?: string
  decimals: number
  markPriceUsd: number
}

type PlannerAsset = RebalancePreviewAssetSummary & AssetMeta

type PlannerLeg = RebalancePreviewLeg & {
  originDecimals: number
  destinationDecimals: number
}

type PlannerSkippedLeg = RebalancePreviewSkippedLeg

export type RebalancePlanResult = {
  investmentId: string
  bucketId: string
  assets: Array<PlannerAsset>
  proposedLegs: Array<PlannerLeg>
  skippedLegs: Array<PlannerSkippedLeg>
  totalPortfolioValueUsd: number
  totalDriftUsd: number
  totalDriftAddressedUsd: number
  residualDriftUsd: number
}

type BuildRebalancePlanArgs =
  | {
      investmentId: string
      investment?: never
    }
  | {
      investment: Investment
      investmentId?: never
    }

function parseDecimals(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0
  const value = Math.trunc(raw)
  if (value < 0 || value > 36) return 0
  return value
}

function toScaledInt(value: number, scaleDigits: number): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n
  return BigInt(Math.floor(value * 10 ** scaleDigits))
}

function toBaseUnitsFloor(args: {
  valueUsd: number
  priceUsd: number
  decimals: number
}): bigint {
  if (!Number.isFinite(args.valueUsd) || args.valueUsd <= 0) return 0n
  if (!Number.isFinite(args.priceUsd) || args.priceUsd <= 0) return 0n

  const scaleDigits = 9
  const valueScaled = toScaledInt(args.valueUsd, scaleDigits)
  const priceScaled = toScaledInt(args.priceUsd, scaleDigits)
  if (valueScaled <= 0n || priceScaled <= 0n) return 0n

  return (valueScaled * 10n ** BigInt(args.decimals)) / priceScaled
}

function computeWeightBps(valueUsd: number, totalValueUsd: number): number {
  if (!(totalValueUsd > 0) || !(valueUsd > 0)) return 0
  return Math.max(
    0,
    Math.min(10_000, Math.round((valueUsd / totalValueUsd) * 10_000)),
  )
}

function buildTargetWeightByAssetId(args: {
  targetComponents: Array<{ assetId: string; weightBps: number }>
}): Map<string, number> {
  const out = new Map<string, number>()
  for (const component of args.targetComponents) {
    out.set(component.assetId, component.weightBps)
  }
  return out
}

function toNumberOrNull(value: string): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

async function loadRebalancePlanInvestment(
  args: BuildRebalancePlanArgs,
): Promise<Investment> {
  if (args.investment !== undefined) {
    return args.investment
  }

  const investment = await getInvestmentById(args.investmentId)
  if (investment) {
    return investment
  }

  throw createAppError({
    domain: 'INVESTMENT',
    reason: 'NOT_FOUND',
    userMessage: 'Investment not found',
    debug: {
      entityId: args.investmentId,
    },
    internalDebug: {
      entityId: args.investmentId,
    },
  })
}

export async function buildRebalancePlan(
  args: BuildRebalancePlanArgs,
): Promise<RebalancePlanResult> {
  const investment = await loadRebalancePlanInvestment(args)

  const bucketRecord = await getBucketById(investment.bucketId, {
    bucketVersion: investment.bucketVersion,
  })
  if (!bucketRecord) {
    throw createAppError({
      domain: 'BUCKET',
      reason: 'NOT_FOUND',
      userMessage: 'Bucket configuration not found for this investment.',
      debug: {
        entityId: investment.bucketId,
      },
      internalDebug: {
        entityId: investment.bucketId,
        input: {
          investmentId: investment.id,
          bucketVersion: investment.bucketVersion,
        },
      },
    })
  }

  const targetComponents =
    investment.componentsSnapshot ??
    bucketRecord.bucket.components.map((component) => ({
      assetId: component.assetId,
      weightBps: component.weightBps,
    }))
  const holdingsSnapshot = await getInvestmentHoldings({
    investmentId: investment.id,
  })

  const relevantAssetIds = Array.from(
    new Set([
      ...targetComponents.map((component) => component.assetId),
      ...holdingsSnapshot.holdings.map((holding) => holding.assetId),
    ]),
  )

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Best-effort refresh only.
  }

  const [registryById, displayById, markSnapshot] = await Promise.all([
    getV2TokenRegistryByIds(relevantAssetIds),
    getTokenDisplayByAssetIds(relevantAssetIds),
    getMarkPriceSnapshotByAssetId({
      assetIds: relevantAssetIds,
      includeChange: false,
    }),
  ])

  const missingPriceAssetIds = relevantAssetIds.filter((assetId) => {
    const price = markSnapshot.pricesByAssetId[assetId]?.priceUsd
    return typeof price !== 'number' || !Number.isFinite(price) || price <= 0
  })
  if (missingPriceAssetIds.length > 0) {
    throw createAppError({
      domain: 'MARKET_DATA',
      reason: 'NO_DATA',
      userMessage: `Unable to price assets for rebalance: ${missingPriceAssetIds
        .slice(0, 3)
        .join(', ')}`,
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          missingPriceAssetIds,
        },
      },
    })
  }

  const targetWeightByAssetId = buildTargetWeightByAssetId({ targetComponents })
  const holdingsByAssetId = holdingsSnapshot.holdingsByAssetId
  const totalPortfolioValueUsd = relevantAssetIds.reduce((sum, assetId) => {
    const holding = holdingsByAssetId.get(assetId)
    return sum + (holding?.valueUsd ?? 0)
  }, 0)

  const assets = relevantAssetIds.map((assetId) => {
    const holding = holdingsByAssetId.get(assetId)
    const display = displayById.get(assetId)
    const registry = registryById.get(assetId)
    const markPriceUsd = markSnapshot.pricesByAssetId[assetId]?.priceUsd
    const decimals = parseDecimals(registry?.decimals)
    const amountFormatted =
      holding?.amountFormatted ?? formatBaseUnits(0n, decimals)
    const amountBase = holding?.amountBase ?? 0n
    const currentValueUsd = holding?.valueUsd ?? 0
    const targetWeightBps = targetWeightByAssetId.get(assetId) ?? 0
    const targetValueUsd = (totalPortfolioValueUsd * targetWeightBps) / 10_000

    return {
      assetId,
      symbol: holding?.symbol ?? display?.symbol ?? registry?.symbol ?? assetId,
      ...(holding?.icon || display?.icon
        ? { icon: holding?.icon ?? display?.icon }
        : {}),
      decimals,
      amountBase: amountBase.toString(),
      amountFormatted,
      markPriceUsd: markPriceUsd ?? 0,
      currentValueUsd,
      currentWeightBps: computeWeightBps(
        currentValueUsd,
        totalPortfolioValueUsd,
      ),
      targetWeightBps,
      targetValueUsd,
      driftUsd: currentValueUsd - targetValueUsd,
    } satisfies PlannerAsset
  })

  assets.sort((a, b) => b.currentValueUsd - a.currentValueUsd)

  const sells = assets
    .filter((asset) => asset.driftUsd > MIN_REBALANCE_DRIFT_USD)
    .map((asset) => ({ asset, remainingUsd: asset.driftUsd }))
  const buys = assets
    .filter((asset) => asset.driftUsd < -MIN_REBALANCE_DRIFT_USD)
    .map((asset) => ({ asset, remainingUsd: -asset.driftUsd }))

  const totalDriftUsd = sells.reduce((sum, sell) => sum + sell.remainingUsd, 0)
  if (
    totalDriftUsd < MIN_REBALANCE_DRIFT_USD ||
    sells.length === 0 ||
    buys.length === 0
  ) {
    return {
      investmentId: investment.id,
      bucketId: investment.bucketId,
      assets,
      proposedLegs: [],
      skippedLegs: [],
      totalPortfolioValueUsd,
      totalDriftUsd,
      totalDriftAddressedUsd: 0,
      residualDriftUsd: totalDriftUsd,
    }
  }

  const proposedLegs: Array<PlannerLeg> = []
  const skippedLegs: Array<PlannerSkippedLeg> = []
  let sellIdx = 0
  let buyIdx = 0
  let totalDriftAddressedUsd = 0

  while (
    sellIdx < sells.length &&
    buyIdx < buys.length &&
    proposedLegs.length < MAX_REBALANCE_LEGS
  ) {
    const sell = sells[sellIdx]
    const buy = buys[buyIdx]

    const matchUsd = Math.min(sell.remainingUsd, buy.remainingUsd)
    if (matchUsd < MIN_REBALANCE_LEG_USD) {
      skippedLegs.push({
        originAssetId: sell.asset.assetId,
        originSymbol: sell.asset.symbol,
        destinationAssetId: buy.asset.assetId,
        destinationSymbol: buy.asset.symbol,
        plannedValueUsd: matchUsd,
        reason: 'DUST',
        message: 'Matched drift fell below the minimum rebalance leg size.',
      })
      if (sell.remainingUsd <= buy.remainingUsd) {
        sellIdx += 1
      } else {
        buyIdx += 1
      }
      continue
    }

    const amountInBase = toBaseUnitsFloor({
      valueUsd: matchUsd,
      priceUsd: sell.asset.markPriceUsd,
      decimals: sell.asset.decimals,
    })
    if (amountInBase <= 0n) {
      skippedLegs.push({
        originAssetId: sell.asset.assetId,
        originSymbol: sell.asset.symbol,
        destinationAssetId: buy.asset.assetId,
        destinationSymbol: buy.asset.symbol,
        plannedValueUsd: matchUsd,
        reason: 'DUST',
        message: 'Rounded leg size fell below one base unit.',
      })
      sellIdx += 1
      continue
    }

    const roundedAmount = toNumberOrNull(
      formatBaseUnits(amountInBase, sell.asset.decimals),
    )
    if (roundedAmount === null) {
      throw createAppError({
        domain: 'SYSTEM',
        reason: 'INVARIANT_VIOLATION_INTERNAL',
        internalDebug: {
          entityId: investment.id,
          input: {
            originAssetId: sell.asset.assetId,
            destinationAssetId: buy.asset.assetId,
            amountInBase: amountInBase.toString(),
            originDecimals: sell.asset.decimals,
          },
        },
      })
    }

    const plannedValueUsd = roundedAmount * sell.asset.markPriceUsd
    if (plannedValueUsd < MIN_REBALANCE_LEG_USD) {
      skippedLegs.push({
        originAssetId: sell.asset.assetId,
        originSymbol: sell.asset.symbol,
        destinationAssetId: buy.asset.assetId,
        destinationSymbol: buy.asset.symbol,
        plannedValueUsd,
        reason: 'DUST',
        message: 'Rounded leg value fell below the minimum rebalance leg size.',
      })
      sellIdx += 1
      continue
    }

    proposedLegs.push({
      originAssetId: sell.asset.assetId,
      originSymbol: sell.asset.symbol,
      ...(sell.asset.icon ? { originIcon: sell.asset.icon } : {}),
      destinationAssetId: buy.asset.assetId,
      destinationSymbol: buy.asset.symbol,
      ...(buy.asset.icon ? { destinationIcon: buy.asset.icon } : {}),
      amountInBase: amountInBase.toString(),
      amountInFormatted: formatBaseUnits(amountInBase, sell.asset.decimals),
      plannedValueUsd,
      targetWeightBps: buy.asset.targetWeightBps,
      originDecimals: sell.asset.decimals,
      destinationDecimals: buy.asset.decimals,
    })

    totalDriftAddressedUsd += plannedValueUsd
    sell.remainingUsd = Math.max(0, sell.remainingUsd - plannedValueUsd)
    buy.remainingUsd = Math.max(0, buy.remainingUsd - plannedValueUsd)

    if (sell.remainingUsd < MIN_REBALANCE_LEG_USD) {
      sellIdx += 1
    }
    if (buy.remainingUsd < MIN_REBALANCE_LEG_USD) {
      buyIdx += 1
    }
  }

  if (
    proposedLegs.length >= MAX_REBALANCE_LEGS &&
    sellIdx < sells.length &&
    buyIdx < buys.length
  ) {
    skippedLegs.push({
      reason: 'LEG_LIMIT',
      message: `Reached the maximum of ${MAX_REBALANCE_LEGS} rebalance legs.`,
    })
  }

  return {
    investmentId: investment.id,
    bucketId: investment.bucketId,
    assets,
    proposedLegs,
    skippedLegs,
    totalPortfolioValueUsd,
    totalDriftUsd,
    totalDriftAddressedUsd,
    residualDriftUsd: Math.max(0, totalDriftUsd - totalDriftAddressedUsd),
  }
}
