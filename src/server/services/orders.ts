import { TRPCError } from '@trpc/server'

import type {
  Bucket,
  OrderStatus,
  QuoteLeg,
  Token,
} from '@/shared/domain/types'

import {
  canonicalizeWeightedAssetComponents,
  mergeDuplicateWeightedAssetComponents,
} from '@/server/services/componentAssetCanonicalization'
import { getBucketById } from '@/server/store/buckets'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

const TOTAL_WEIGHT_BPS = 10_000

type BucketComponentWeight = Pick<
  Bucket['components'][number],
  'assetId' | 'weightBps'
>

/**
 * Allocates a total base-unit amount across multiple legs by weight (in basis points).
 * Any remainder from integer division is assigned to the first leg.
 */
export function allocateByWeightBps(
  totalBase: bigint,
  weightsBps: Array<number>,
): Array<bigint> {
  const allocations = weightsBps.map((w) => (totalBase * BigInt(w)) / 10_000n)

  const allocatedSum = allocations.reduce((sum, n) => sum + n, 0n)
  const remainder = totalBase - allocatedSum
  if (remainder !== 0n && allocations.length > 0) {
    allocations[0] = allocations[0] + remainder
  }

  return allocations
}

/**
 * Aggregates individual leg statuses into a single order status.
 * Priority: FAILED > REFUNDED > INCOMPLETE_DEPOSIT > SUCCESS > PROCESSING > KNOWN_DEPOSIT_TX > PENDING_DEPOSIT
 */
export function aggregateOrderStatus(
  statuses: Array<OrderStatus>,
): OrderStatus {
  if (statuses.includes('FAILED')) return 'FAILED'
  if (statuses.includes('REFUNDED')) return 'REFUNDED'
  if (statuses.includes('INCOMPLETE_DEPOSIT')) return 'INCOMPLETE_DEPOSIT'

  if (statuses.length > 0 && statuses.every((s) => s === 'SUCCESS')) {
    return 'SUCCESS'
  }

  if (statuses.includes('PROCESSING')) return 'PROCESSING'
  if (statuses.includes('KNOWN_DEPOSIT_TX')) return 'KNOWN_DEPOSIT_TX'

  return 'PENDING_DEPOSIT'
}

async function resolveBucketWithComponentOverride(args: {
  bucket: Bucket
  componentsOverride?: Array<BucketComponentWeight>
}): Promise<Bucket> {
  if (!args.componentsOverride) return args.bucket

  const override = args.componentsOverride
  const [canonicalBucketComponents, canonicalOverride] = await Promise.all([
    canonicalizeWeightedAssetComponents(
      args.bucket.components.map((component) => ({
        assetId: component.assetId,
        weightBps: component.weightBps,
      })),
    ),
    canonicalizeWeightedAssetComponents(
      override.map((component) => ({
        assetId: component.assetId,
        weightBps: component.weightBps,
      })),
    ),
  ])

  const mergedBucketComponents = mergeDuplicateWeightedAssetComponents(
    canonicalBucketComponents,
  )
  const overrideIds = canonicalOverride.map((component) => component.assetId)
  const overrideIdSet = new Set(overrideIds)
  if (overrideIdSet.size !== overrideIds.length) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Duplicate snapshot components',
    })
  }

  const mergedOverride =
    mergeDuplicateWeightedAssetComponents(canonicalOverride)
  const bucketIds = mergedBucketComponents.map((component) => component.assetId)
  const bucketIdSet = new Set(bucketIds)
  const missing = bucketIds.filter((id) => !overrideIdSet.has(id))
  const extra = overrideIds.filter((id) => !bucketIdSet.has(id))
  if (missing.length > 0 || extra.length > 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Snapshot components do not match bucket constituents. Missing: ${
        missing.join(', ') || 'none'
      }, extra: ${extra.join(', ') || 'none'}`,
    })
  }

  const totalWeightBps = mergedOverride.reduce(
    (sum, component) => sum + component.weightBps,
    0,
  )
  if (totalWeightBps !== TOTAL_WEIGHT_BPS) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Snapshot weights must sum to ${TOTAL_WEIGHT_BPS} bps`,
    })
  }

  const weightById = new Map(
    mergedOverride.map((component) => [component.assetId, component.weightBps]),
  )

  return {
    ...args.bucket,
    components: mergedBucketComponents.map((component) => ({
      ...component,
      weightBps: weightById.get(component.assetId) ?? component.weightBps,
    })),
  }
}

export interface PrepareQuoteLegsInput {
  bucketId: string
  bucketVersion?: number
  componentsOverride?: Array<BucketComponentWeight>
  fundingTokenId: string
  spendAmount: string
  slippageBps: number
}

export interface PrepareQuoteLegsResult {
  bucket: Bucket
  fundingToken: Token
  legs: Array<QuoteLeg>
  allocationsBase: Array<bigint>
}

export interface FundingAllocationBaseInput {
  fundingTokenId: string
  amountBase: bigint
}

export interface PreparedMultiSwapLeg {
  fundingTokenId: string
  fundingToken: Token
  destinationAssetId: string
  weightBps: number
  amountBase: bigint
  quoteLeg: QuoteLeg
}

export interface PrepareMultiSwapLegsResult {
  bucket: Bucket
  fundingToken: Token
  legs: Array<QuoteLeg>
  swapLegs: Array<PreparedMultiSwapLeg>
  totalSpendBase: bigint
}

/**
 * Prepares the quote legs for a bucket order.
 * Consolidates shared logic between preview and confirm procedures.
 *
 * @throws TRPCError NOT_FOUND if bucket is not found
 * @throws TRPCError BAD_REQUEST if funding token is unsupported
 */
export async function prepareQuoteLegs(
  input: PrepareQuoteLegsInput,
  getFundingTokenMeta: (id: string) => Promise<Token | undefined>,
): Promise<PrepareQuoteLegsResult> {
  const record = await getBucketById(input.bucketId, {
    bucketVersion: input.bucketVersion,
  })
  if (!record) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Bucket not found' })
  }

  const bucket = await resolveBucketWithComponentOverride({
    bucket: record.bucket,
    componentsOverride: input.componentsOverride,
  })

  const fundingToken = await getFundingTokenMeta(input.fundingTokenId)
  if (!fundingToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported funding token',
    })
  }

  const totalBase = decimalToBaseUnits(input.spendAmount, fundingToken.decimals)
  const allocationsBase = allocateByWeightBps(
    totalBase,
    bucket.components.map((c) => c.weightBps),
  )

  const tokenById = await getTokenDisplayByAssetIds(
    bucket.components.map((c) => c.assetId),
  )

  const legs: Array<QuoteLeg> = bucket.components.map((c, idx) => {
    const base = allocationsBase[idx] ?? 0n
    return {
      assetId: c.assetId,
      weightBps: c.weightBps,
      spendAmount: formatBaseUnits(base, fundingToken.decimals),
      token: tokenById.get(c.assetId),
    }
  })

  return { bucket, fundingToken, legs, allocationsBase }
}

export async function prepareMultiSwapLegs(
  args: {
    bucketId: string
    bucketVersion?: number
    componentsOverride?: Array<BucketComponentWeight>
    fundingAllocations: Array<FundingAllocationBaseInput>
  },
  getFundingTokenMeta: (id: string) => Promise<Token | undefined>,
): Promise<PrepareMultiSwapLegsResult> {
  const record = await getBucketById(args.bucketId, {
    bucketVersion: args.bucketVersion,
  })
  if (!record) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Bucket not found' })
  }

  const bucket = await resolveBucketWithComponentOverride({
    bucket: record.bucket,
    componentsOverride: args.componentsOverride,
  })

  const fundingTokens = await Promise.all(
    args.fundingAllocations.map(async (a) => ({
      fundingTokenId: a.fundingTokenId,
      token: await getFundingTokenMeta(a.fundingTokenId),
      amountBase: a.amountBase,
    })),
  )

  const missing = fundingTokens.find((t) => !t.token)
  if (missing) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Unsupported funding token: ${missing.fundingTokenId}`,
    })
  }

  const canonicalToken = fundingTokens[0]?.token
  if (!canonicalToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Missing funding allocations',
    })
  }

  const allSameDecimals = fundingTokens.every(
    (t) => t.token!.decimals === canonicalToken.decimals,
  )
  if (!allSameDecimals) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Mixed token decimals are not supported for multi-funding',
    })
  }

  const tokenById = await getTokenDisplayByAssetIds(
    bucket.components.map((c) => c.assetId),
  )

  const swapLegs: Array<PreparedMultiSwapLeg> = []

  for (const allocation of fundingTokens) {
    const token = allocation.token!
    if (allocation.amountBase <= 0n) continue

    const allocationsBase = allocateByWeightBps(
      allocation.amountBase,
      bucket.components.map((c) => c.weightBps),
    )

    for (const [idx, component] of bucket.components.entries()) {
      const base = allocationsBase[idx] ?? 0n
      if (base <= 0n) continue

      const quoteLeg: QuoteLeg = {
        assetId: component.assetId,
        weightBps: component.weightBps,
        spendAmount: formatBaseUnits(base, token.decimals),
        token: tokenById.get(component.assetId),
      }

      swapLegs.push({
        fundingTokenId: allocation.fundingTokenId,
        fundingToken: token,
        destinationAssetId: component.assetId,
        weightBps: component.weightBps,
        amountBase: base,
        quoteLeg,
      })
    }
  }

  const totalSpendBase = args.fundingAllocations.reduce(
    (sum, a) => sum + a.amountBase,
    0n,
  )

  return {
    bucket,
    fundingToken: canonicalToken,
    legs: swapLegs.map((l) => l.quoteLeg),
    swapLegs,
    totalSpendBase,
  }
}
