/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { portfolioRouter } from './portfolio'

import type { Order } from '@/shared/domain/types'

import { upsertMockOrder } from '@/server/store/orders'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickTokensMock } = vi.hoisted(() => ({
  oneClickTokensMock: vi.fn(),
}))

const { getBucketComparisonMock } = vi.hoisted(() => ({
  getBucketComparisonMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketComparison: getBucketComparisonMock,
  getBucketSeries: vi.fn(),
  getPortfolioBenchmarks: vi.fn(() => []),
}))

function makeTestContext() {
  const request = new Request('http://localhost/trpc', {
    headers: {
      host: 'example.com',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'example.com',
    },
  })
  return createTRPCContext({ request, resHeaders: new Headers() })
}

describe('portfolioRouter.getInvestmentPerformance (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_portfolio_perf',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    oneClickTokensMock.mockResolvedValue([
      {
        assetId: 'nep141:usdt.tether-token.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'USDT',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:btc.omft.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'BTC',
        price: 100_000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getBucketComparisonMock.mockResolvedValue({
      days: 30,
      interval: 'day',
      bucket: [
        { t: new Date('2026-01-01T00:00:00.000Z'), valueUsd: 100 },
        { t: new Date('2026-01-10T00:00:00.000Z'), valueUsd: 110 },
      ],
      componentSeries: [
        {
          assetId: 'nep141:btc.omft.near',
          points: [
            { t: new Date('2026-01-01T00:00:00.000Z'), valueUsd: 100 },
            { t: new Date('2026-01-10T00:00:00.000Z'), valueUsd: 110 },
          ],
        },
      ],
      benchmarks: [],
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('returns lifecycle open/close metadata from investment_view', async () => {
    const openSettledAt = new Date('2026-01-01T00:05:00.000Z')
    const closeSettledAt = new Date('2026-01-05T01:02:03.000Z')
    const now = new Date('2026-01-01T00:00:00.000Z')

    const investOrderId = '00000000-0000-0000-0000-000000000301'
    const exitOrderId = '00000000-0000-0000-0000-000000000302'

    const investOrder: Order = {
      id: investOrderId,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '100',
            spendAmountUsd: '100',
            estimatedOutAmount: '100000',
            estimatedOutAmountFormatted: '0.001',
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt,
      openIntentHash: 'intent_open',
      openTxHash: 'near_tx_open',
      openBlockHeight: 123,
      openBlockTimestamp: openSettledAt,
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '100000000',
          amountInFormatted: '100',
          minAmountOut: '90000',
          amountOutFormatted: '0.001',
          status: 'SUCCESS',
          updatedAt: openSettledAt,
          swapDetails: {
            intentHashes: ['intent_open'],
            nearTxHashes: ['near_tx_open'],
          },
        },
      ],
    }

    const exitOrder: Order = {
      id: exitOrderId,
      bucketId: 'left-curve',
      createdAt: new Date('2026-01-05T01:00:00.000Z'),
      updatedAt: closeSettledAt,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'EXIT',
        exitForOrderId: investOrderId,
        spendAmount: 'ALL',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: 'ALL',
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: closeSettledAt,
      openIntentHash: 'intent_close',
      openTxHash: 'near_tx_close',
      openBlockHeight: 456,
      openBlockTimestamp: closeSettledAt,
      swapLegs: [
        {
          destinationAssetId: 'nep141:usdt.tether-token.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '100000',
          amountInFormatted: '0.001',
          minAmountOut: '95000000',
          amountOutFormatted: '95',
          status: 'SUCCESS',
          updatedAt: closeSettledAt,
          swapDetails: {
            intentHashes: ['intent_close'],
            nearTxHashes: ['near_tx_close'],
          },
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await upsertMockOrder(exitOrder)

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.getInvestmentPerformance({
      orderId: investOrderId,
    })

    expect(res).toBeTruthy()
    expect(res?.openOrderId).toBe(investOrderId)
    expect(res?.closeOrderId).toBe(exitOrderId)
    expect(res?.lifecycle.openAt?.toISOString()).toBe(
      openSettledAt.toISOString(),
    )
    expect(res?.lifecycle.closeAt?.toISOString()).toBe(
      closeSettledAt.toISOString(),
    )
    expect(res?.lifecycle.open.intentHash).toBe('intent_open')
    expect(res?.lifecycle.open.txHash).toBe('near_tx_open')
    expect(res?.lifecycle.close.intentHash).toBe('intent_close')
    expect(res?.lifecycle.close.txHash).toBe('near_tx_close')
    expect(res?.lifecycle.legs[0]?.intentHashes).toEqual(['intent_open'])
  })

  it('uses a current-time comparison window for closed investments', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'))
    try {
      getBucketComparisonMock.mockClear()

      const openSettledAt = new Date('2025-01-01T00:00:00.000Z')
      const closeSettledAt = new Date('2025-01-10T00:00:00.000Z')

      const investOrderId = '00000000-0000-0000-0000-000000000311'
      const exitOrderId = '00000000-0000-0000-0000-000000000312'

      const investOrder: Order = {
        id: investOrderId,
        bucketId: 'left-curve',
        createdAt: openSettledAt,
        updatedAt: closeSettledAt,
        status: 'SUCCESS',
        intentsAccountId: 'user.near',
        quote: {
          bucketId: 'left-curve',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          kind: 'INVEST',
          spendAmount: '100',
          slippageBps: 50,
          legs: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: '100',
              spendAmountUsd: '100',
            },
          ],
          disclaimer: 'test',
        },
        openSettledAt,
        closeSettledAt,
        swapLegs: [
          {
            destinationAssetId: 'nep141:btc.omft.near',
            depositAddress: 'deposit.near',
            depositType: 'INTENTS',
            fundingTokenId: 'nep141:usdt.tether-token.near',
            amountIn: '100000000',
            amountInFormatted: '100',
            minAmountOut: '90000',
            amountOutFormatted: '0.001',
            status: 'SUCCESS',
            updatedAt: openSettledAt,
          },
        ],
      }

      const exitOrder: Order = {
        id: exitOrderId,
        bucketId: 'left-curve',
        createdAt: closeSettledAt,
        updatedAt: closeSettledAt,
        status: 'SUCCESS',
        intentsAccountId: 'user.near',
        quote: {
          bucketId: 'left-curve',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          kind: 'EXIT',
          exitForOrderId: investOrderId,
          spendAmount: 'ALL',
          slippageBps: 50,
          legs: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: 'ALL',
            },
          ],
          disclaimer: 'test',
        },
        swapLegs: [
          {
            destinationAssetId: 'nep141:usdt.tether-token.near',
            depositAddress: 'deposit.near',
            depositType: 'INTENTS',
            fundingTokenId: 'nep141:btc.omft.near',
            amountIn: '100000',
            amountInFormatted: '0.001',
            minAmountOut: '95000000',
            amountOutFormatted: '95',
            status: 'SUCCESS',
            updatedAt: closeSettledAt,
          },
        ],
      }

      await upsertMockOrder(investOrder)
      await upsertMockOrder(exitOrder)

      const trpc = createTRPCRouter({ portfolio: portfolioRouter })
      const caller = trpc.createCaller(makeTestContext())
      await caller.portfolio.getInvestmentPerformance({
        orderId: investOrderId,
      })

      expect(getBucketComparisonMock).toHaveBeenCalled()
      const comparisonArgs = getBucketComparisonMock.mock.calls.at(-1)?.[0]
      expect(comparisonArgs?.days).toBe(365)
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses hourly comparison interval when investment window is under one day', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'))
    try {
      getBucketComparisonMock.mockClear()

      const openSettledAt = new Date('2026-03-01T06:00:00.000Z')
      const investOrderId = '00000000-0000-0000-0000-000000000321'

      const investOrder: Order = {
        id: investOrderId,
        bucketId: 'left-curve',
        createdAt: openSettledAt,
        updatedAt: openSettledAt,
        status: 'SUCCESS',
        intentsAccountId: 'user.near',
        quote: {
          bucketId: 'left-curve',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          kind: 'INVEST',
          spendAmount: '100',
          slippageBps: 50,
          legs: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: '100',
              spendAmountUsd: '100',
            },
          ],
          disclaimer: 'test',
        },
        openSettledAt,
        swapLegs: [
          {
            destinationAssetId: 'nep141:btc.omft.near',
            depositAddress: 'deposit.near',
            depositType: 'INTENTS',
            fundingTokenId: 'nep141:usdt.tether-token.near',
            amountIn: '100000000',
            amountInFormatted: '100',
            minAmountOut: '90000',
            amountOutFormatted: '0.001',
            status: 'SUCCESS',
            updatedAt: openSettledAt,
          },
        ],
      }

      await upsertMockOrder(investOrder)

      const trpc = createTRPCRouter({ portfolio: portfolioRouter })
      const caller = trpc.createCaller(makeTestContext())
      await caller.portfolio.getInvestmentPerformance({
        orderId: investOrderId,
      })

      expect(getBucketComparisonMock).toHaveBeenCalled()
      const comparisonArgs = getBucketComparisonMock.mock.calls.at(-1)?.[0]
      expect(comparisonArgs?.interval).toBe('hour')
    } finally {
      vi.useRealTimers()
    }
  })
})
