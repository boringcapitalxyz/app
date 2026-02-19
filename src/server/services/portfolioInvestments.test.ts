import { describe, expect, it } from 'vitest'

import { filterActiveInvestmentOrdersFromSuccessOrders } from './portfolioInvestments'

import { OrderSchema } from '@/shared/domain/types'

function buildInvestmentOrder(args: {
  id: string
  investmentId?: string
  bucketId?: string
  intentsAccountId?: string
  createdAt: Date
  outputsByAssetId: Record<string, string> // base units
}) {
  const bucketId = args.bucketId ?? 'bucket-1'
  const investmentId = args.investmentId ?? args.id
  const intentsAccountId = args.intentsAccountId ?? 'demo.near'

  const outputEntries = Object.entries(args.outputsByAssetId)
  const outputWeightBps =
    outputEntries.length > 0 ? Math.floor(10_000 / outputEntries.length) : 0
  const legs = outputEntries.map(([assetId, estimatedOutAmount]) => ({
    assetId,
    weightBps: Math.max(1, Math.min(10_000, outputWeightBps)),
    spendAmount: '1',
    spendAmountUsd: '1',
    estimatedOutAmount,
    estimatedOutAmountFormatted: '1',
    estimatedOutAmountUsd: '1',
    minOutAmount: '0',
  }))

  const swapLegs = legs.map((leg, idx) => ({
    destinationAssetId: leg.assetId,
    depositAddress: `intents:deposit:${args.id}:${idx}`,
    amountIn: '1',
    amountInFormatted: '1',
    minAmountOut: '0',
    amountOutFormatted: '1',
    status: 'SUCCESS' as const,
    fundingTokenId: 'usdc.near',
  }))

  return OrderSchema.parse({
    id: args.id,
    investmentId,
    bucketId,
    createdAt: args.createdAt,
    updatedAt: args.createdAt,
    status: 'SUCCESS',
    quote: {
      bucketId,
      fundingTokenId: 'usdc.near',
      kind: 'INVEST',
      spendAmount: '100',
      slippageBps: 50,
      legs,
      disclaimer: 'test',
    },
    intentsAccountId,
    swapLegs,
  })
}

function buildExitOrder(args: {
  id: string
  investmentId?: string
  bucketId?: string
  intentsAccountId?: string
  createdAt: Date
  amountsByAssetId: Record<string, string> // base units (sold)
  exitForOrderId: string
}) {
  const bucketId = args.bucketId ?? 'bucket-1'
  const investmentId = args.investmentId ?? args.exitForOrderId
  const intentsAccountId = args.intentsAccountId ?? 'demo.near'

  const entries = Object.entries(args.amountsByAssetId)
  const exitWeightBps =
    entries.length > 0 ? Math.floor(10_000 / entries.length) : 0
  const legs = entries.map(([assetId]) => ({
    assetId,
    weightBps: Math.max(1, Math.min(10_000, exitWeightBps)),
    spendAmount: 'ALL',
  }))

  const swapLegs = entries.map(([assetId, amountIn], idx) => ({
    destinationAssetId: 'usdc.near',
    depositAddress: `intents:exit:${args.id}:${idx}`,
    fundingTokenId: assetId,
    amountIn,
    amountInFormatted: amountIn,
    minAmountOut: '0',
    amountOutFormatted: '1',
    status: 'SUCCESS' as const,
  }))

  return OrderSchema.parse({
    id: args.id,
    investmentId,
    bucketId,
    createdAt: args.createdAt,
    updatedAt: args.createdAt,
    status: 'SUCCESS',
    quote: {
      bucketId,
      fundingTokenId: 'usdc.near',
      kind: 'EXIT',
      exitForOrderId: args.exitForOrderId,
      spendAmount: 'ALL',
      slippageBps: 50,
      legs,
      disclaimer: 'test',
    },
    intentsAccountId,
    swapLegs,
  })
}

describe('filterActiveInvestmentOrdersFromSuccessOrders', () => {
  it('returns investment orders when there are no exits', () => {
    const inv = buildInvestmentOrder({
      id: 'inv-1',
      createdAt: new Date('2026-02-01T00:00:00Z'),
      outputsByAssetId: { 'token:a': '100', 'token:b': '200' },
    })

    expect(filterActiveInvestmentOrdersFromSuccessOrders([inv])).toEqual([inv])
  })

  it('does not include exit orders as investments', () => {
    const exit = buildExitOrder({
      id: 'exit-1',
      createdAt: new Date('2026-02-02T00:00:00Z'),
      amountsByAssetId: { 'token:a': '100', 'token:b': '200' },
      exitForOrderId: 'inv-1',
    })

    expect(filterActiveInvestmentOrdersFromSuccessOrders([exit])).toEqual([])
  })

  it('removes investments that have a matching exit (explicit exitForOrderId)', () => {
    const inv = buildInvestmentOrder({
      id: 'inv-1',
      createdAt: new Date('2026-02-01T00:00:00Z'),
      outputsByAssetId: { 'token:a': '100', 'token:b': '200' },
    })
    const exit = buildExitOrder({
      id: 'exit-1',
      createdAt: new Date('2026-02-02T00:00:00Z'),
      amountsByAssetId: { 'token:a': '100', 'token:b': '200' },
      exitForOrderId: inv.id,
    })

    expect(filterActiveInvestmentOrdersFromSuccessOrders([exit, inv])).toEqual(
      [],
    )
  })
})
