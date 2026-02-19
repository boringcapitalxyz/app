import { describe, expect, it } from 'vitest'

import {
  computeBucketPnLRows,
  computeBucketPnLRowsFromIndexedQuotes,
} from './portfolioPnL'

import type { Bucket, Order } from '@/shared/domain/types'

function makeSuccessOrder(args: {
  id: string
  bucketId: string
  intentsAccountId: string
  createdAt: Date
  legs: Array<{
    assetId: string
    weightBps: number
    spendAmountUsd: string
    estimatedOutAmount: string
  }>
}): Order {
  return {
    id: args.id,
    investmentId: `inv-${args.id}`,
    bucketId: args.bucketId,
    createdAt: args.createdAt,
    updatedAt: args.createdAt,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: args.bucketId,
      fundingTokenId: 'nep141:wrap.near',
      kind: 'INVEST',
      spendAmount: '0',
      slippageBps: 50,
      legs: args.legs.map((leg) => ({
        assetId: leg.assetId,
        weightBps: leg.weightBps,
        spendAmount: '0',
        spendAmountUsd: leg.spendAmountUsd,
        estimatedOutAmount: leg.estimatedOutAmount,
      })),
      disclaimer: 'test',
    },
    swapLegs: args.legs.map((leg) => ({
      destinationAssetId: leg.assetId,
      depositAddress: 'intents:deposit:test',
      depositType: 'INTENTS',
      amountIn: '0',
      amountInFormatted: '0',
      minAmountOut: '0',
      amountOutFormatted: '0',
      status: 'SUCCESS',
    })),
  }
}

describe('portfolioPnL', () => {
  it('aggregates bucket PnL across multiple orders', async () => {
    const intentsAccountId = 'demo.near'
    const bucketId = 'b1'

    const orders: Array<Order> = [
      makeSuccessOrder({
        id: 'o1',
        bucketId,
        intentsAccountId,
        createdAt: new Date('2025-01-01T00:00:00Z'),
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5000,
            spendAmountUsd: '50.00',
            estimatedOutAmount: '100',
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 5000,
            spendAmountUsd: '50.00',
            estimatedOutAmount: '200',
          },
        ],
      }),
      makeSuccessOrder({
        id: 'o2',
        bucketId,
        intentsAccountId,
        createdAt: new Date('2025-01-02T00:00:00Z'),
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5000,
            spendAmountUsd: '100.00',
            estimatedOutAmount: '50',
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 5000,
            spendAmountUsd: '100.00',
            estimatedOutAmount: '100',
          },
        ],
      }),
    ]

    const rows = await computeBucketPnLRows({
      intentsAccountId,
      orders,
      bucketNameById: new Map([[bucketId, 'Bucket One']]),
      getBucketSeries: () => {
        return Promise.resolve([
          { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 1.0 },
          { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 1.1 },
          { t: new Date('2025-01-03T00:00:00Z'), valueUsd: 1.21 },
        ])
      },
      getIntentsBalances: () => {
        return Promise.resolve({
          balances: {
            'nep141:btc.omft.near': '150',
            'nep141:eth.omft.near': '300',
          },
        })
      },
      nowMs: Date.UTC(2025, 0, 3),
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      bucketId,
      bucketName: 'Bucket One',
      orderCount: 2,
      investedUsd: '300.00',
      valueUsd: '341.00',
      pnlUsd: '41.00',
      pnlPct: '13.67',
      balanceChanged: false,
      balanceChangedTokenIds: [],
    })
    expect(rows[0]?.firstBuyAt.toISOString()).toBe('2025-01-01T00:00:00.000Z')
    expect(rows[0]?.lastBuyAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
  })

  it('flags bucket balance drift when Intents balances differ from expected holdings', async () => {
    const intentsAccountId = 'demo.near'
    const bucketId = 'b1'

    const orders: Array<Order> = [
      makeSuccessOrder({
        id: 'o1',
        bucketId,
        intentsAccountId,
        createdAt: new Date('2025-01-01T00:00:00Z'),
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmountUsd: '100.00',
            estimatedOutAmount: '100',
          },
        ],
      }),
    ]

    const rows = await computeBucketPnLRows({
      intentsAccountId,
      orders,
      bucketNameById: new Map([[bucketId, 'Bucket One']]),
      getBucketSeries: () => {
        return Promise.resolve([
          { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 1.0 },
          { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 1.0 },
        ])
      },
      getIntentsBalances: () => {
        return Promise.resolve({ balances: { 'nep141:btc.omft.near': '99' } })
      },
      nowMs: Date.UTC(2025, 0, 2),
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]?.balanceChanged).toBe(true)
    expect(rows[0]?.balanceChangedTokenIds).toEqual(['nep141:btc.omft.near'])
  })

  it('aggregates bucket PnL from indexed quotes (BigQuery)', async () => {
    const bucket: Bucket = {
      id: 'left-curve',
      name: 'Left-curve',
      description: 'Test',
      riskTag: 'medium',
      benchmarkIds: [],
      components: [
        { assetId: 'nep141:btc.omft.near', weightBps: 7000 },
        { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
      ],
    }

    const rows = await computeBucketPnLRowsFromIndexedQuotes({
      buckets: [bucket],
      quotes: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          timestamp: new Date('2026-02-01T12:20:08.389Z'),
          amountInUsd: 0.1399,
        },
        {
          destinationAssetId: 'nep141:eth.omft.near',
          timestamp: new Date('2026-02-01T12:20:08.390Z'),
          amountInUsd: 0.0599,
        },
      ],
      getBucketSeries: () =>
        Promise.resolve([
          { t: new Date('2026-02-01T00:00:00Z'), valueUsd: 1.0 },
          { t: new Date('2026-02-02T00:00:00Z'), valueUsd: 1.1 },
        ]),
      nowMs: Date.UTC(2026, 1, 2),
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      bucketId: 'left-curve',
      bucketName: 'Left-curve',
      orderCount: 1,
      investedUsd: '0.20',
      valueUsd: '0.22',
      pnlUsd: '0.02',
      pnlPct: '10.00',
      balanceChanged: false,
      balanceChangedTokenIds: [],
    })
  })
})
