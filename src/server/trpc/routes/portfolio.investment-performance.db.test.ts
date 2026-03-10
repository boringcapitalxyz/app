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

import { HTTPError } from '@/server/lib/http'
import { upsertMockOrder } from '@/server/store/orders'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickTokensMock } = vi.hoisted(() => ({
  oneClickTokensMock: vi.fn(),
}))

const { getBucketComparisonMock } = vi.hoisted(() => ({
  getBucketComparisonMock: vi.fn(),
}))

const { oneClickQuoteMock } = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
}))

const {
  ensureV2TokenRegistryFreshMock,
  getMarkPriceSnapshotByAssetIdMock,
  getTokenDisplayByAssetIdsMock,
  getV2TokenRegistryByIdsMock,
} = vi.hoisted(() => ({
  ensureV2TokenRegistryFreshMock: vi.fn(),
  getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
  getV2TokenRegistryByIdsMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: vi.fn(),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: vi.fn(() => []),
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketComparison: getBucketComparisonMock,
  getBucketSeries: vi.fn(),
  getPortfolioBenchmarks: vi.fn(() => []),
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

vi.mock('@/server/services/tokenRegistry', () => ({
  ensureV2TokenRegistryFresh: ensureV2TokenRegistryFreshMock,
  getV2TokenRegistryByIds: getV2TokenRegistryByIdsMock,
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

function makeBridgeAmountTooLowError(minimumBase: string): HTTPError {
  return new HTTPError({
    message: `HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: Amount is too low for bridge, try at least ${minimumBase}`,
    status: 400,
    statusText: 'Bad Request',
    url: 'https://1click.chaindefuser.com/v0/quote',
    responseMessage: `Amount is too low for bridge, try at least ${minimumBase}`,
    correlationId: 'cid-too-small',
    retryable: false,
  })
}

describe('portfolioRouter.getInvestmentPage (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_portfolio_perf',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    const { getAppDb } = await import('@/server/db/appDb')
    await getAppDb()
      .insertInto('v2_tokens')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
          chain_type: 'near',
          contract_address: 'usdt.tether-token.near',
          decimals: 6,
          symbol: 'USDT',
          name: 'USDT',
          icon_url: null,
          coingecko_id: 'tether',
          source: 'manual',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        {
          token_id: 'nep141:btc.omft.near',
          chain_type: 'near',
          contract_address: 'btc.omft.near',
          decimals: 8,
          symbol: 'BTC',
          name: 'BTC',
          icon_url: null,
          coingecko_id: 'bitcoin',
          source: 'manual',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        {
          token_id: 'nep141:eth.omft.near',
          chain_type: 'near',
          contract_address: 'eth.omft.near',
          decimals: 8,
          symbol: 'ETH',
          name: 'ETH',
          icon_url: null,
          coingecko_id: 'ethereum',
          source: 'manual',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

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
      {
        assetId: 'nep141:eth.omft.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'ETH',
        price: 2_000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    ensureV2TokenRegistryFreshMock.mockResolvedValue(undefined)
    getV2TokenRegistryByIdsMock.mockImplementation((assetIds) => {
      const rows = new Map()
      for (const assetId of assetIds) {
        if (assetId === 'nep141:usdt.tether-token.near') {
          rows.set(assetId, { symbol: 'USDT', decimals: 6 })
        }
        if (assetId === 'nep141:btc.omft.near') {
          rows.set(assetId, { symbol: 'BTC', decimals: 8 })
        }
        if (assetId === 'nep141:eth.omft.near') {
          rows.set(assetId, { symbol: 'ETH', decimals: 8 })
        }
      }
      return rows
    })
    getTokenDisplayByAssetIdsMock.mockImplementation((assetIds) => {
      const rows = new Map()
      for (const assetId of assetIds) {
        if (assetId === 'nep141:usdt.tether-token.near') {
          rows.set(assetId, { symbol: 'USDT' })
        }
        if (assetId === 'nep141:btc.omft.near') {
          rows.set(assetId, { symbol: 'BTC' })
        }
        if (assetId === 'nep141:eth.omft.near') {
          rows.set(assetId, { symbol: 'ETH' })
        }
      }
      return rows
    })
    getMarkPriceSnapshotByAssetIdMock.mockImplementation(() => ({
      asOf: new Date(),
      pricesByAssetId: {
        'nep141:usdt.tether-token.near': {
          assetId: 'nep141:usdt.tether-token.near',
          priceUsd: 1,
          source: 'coingecko',
        },
        'nep141:btc.omft.near': {
          assetId: 'nep141:btc.omft.near',
          priceUsd: 100_000,
          source: 'coingecko',
        },
        'nep141:eth.omft.near': {
          assetId: 'nep141:eth.omft.near',
          priceUsd: 2_000,
          source: 'coingecko',
        },
      },
    }))
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        amountIn: '100000',
        amountInFormatted: '0.001',
        amountInUsd: '100',
        amountOut: '1000000',
        amountOutFormatted: '1',
        amountOutUsd: '1',
        minAmountOut: '900000',
        timeEstimate: 30,
      },
    })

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
  }, 300_000)

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 300_000)

  it('returns lifecycle open/close metadata from investment_view', async () => {
    const openSettledAt = new Date('2026-01-01T00:05:00.000Z')
    const closeSettledAt = new Date('2026-01-05T01:02:03.000Z')
    const now = new Date('2026-01-01T00:00:00.000Z')

    const investOrderId = '00000000-0000-0000-0000-000000000301'
    const exitOrderId = '00000000-0000-0000-0000-000000000302'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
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
      investmentId: investment.id,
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
    const { markRunningFromOrder, markClosedFromOrder } =
      await import('@/server/store/investments')
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now: openSettledAt,
    })
    await markClosedFromOrder({
      investmentId: investment.id,
      order: exitOrder,
      now: closeSettledAt,
    })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.getInvestmentPage({
      investmentId: investment.id,
    })

    expect(res).toBeTruthy()
    if (!res) {
      throw new Error('Expected investment page payload')
    }
    expect(res.openOrder?.id).toBe(investOrderId)
    expect(res.closeOrder?.id).toBe(exitOrderId)
    const lifecycle = res.lifecycle
    expect(lifecycle).toBeTruthy()
    if (!lifecycle) {
      throw new Error('Expected lifecycle data for closed investment')
    }
    expect(lifecycle.openAt.toISOString()).toBe(openSettledAt.toISOString())
    expect(lifecycle.closeAt?.toISOString()).toBe(closeSettledAt.toISOString())
    expect(lifecycle.open.intentHash).toBe('intent_open')
    expect(lifecycle.open.txHash).toBe('near_tx_open')
    expect(lifecycle.close.intentHash).toBe('intent_close')
    expect(lifecycle.close.txHash).toBe('near_tx_close')
    expect(lifecycle.legs[0]?.intentHashes).toEqual(['intent_open'])
  })

  it('uses a lifecycle comparison window for closed investments', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'))
    try {
      getBucketComparisonMock.mockClear()

      const openSettledAt = new Date('2025-01-01T00:00:00.000Z')
      const closeSettledAt = new Date('2025-01-10T00:00:00.000Z')

      const investOrderId = '00000000-0000-0000-0000-000000000311'
      const exitOrderId = '00000000-0000-0000-0000-000000000312'
      const { upsertUser } = await import('@/server/store/users')
      const { createInvestmentForBucket } =
        await import('@/server/store/investments')
      await upsertUser({ id: 'user.near', now: openSettledAt })
      const investment = await createInvestmentForBucket({
        intentsAccountId: 'user.near',
        bucketId: 'left-curve',
        now: openSettledAt,
      })

      const investOrder: Order = {
        id: investOrderId,
        investmentId: investment.id,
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
        investmentId: investment.id,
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
      const { markRunningFromOrder, markClosedFromOrder } =
        await import('@/server/store/investments')
      await markRunningFromOrder({
        investmentId: investment.id,
        order: investOrder,
        now: openSettledAt,
      })
      await markClosedFromOrder({
        investmentId: investment.id,
        order: exitOrder,
        now: closeSettledAt,
      })

      const trpc = createTRPCRouter({ portfolio: portfolioRouter })
      const caller = trpc.createCaller(makeTestContext())
      await caller.portfolio.getInvestmentPage({
        investmentId: investment.id,
      })

      expect(getBucketComparisonMock).toHaveBeenCalled()
      const comparisonArgs = getBucketComparisonMock.mock.calls.at(-1)?.[0]
      expect(comparisonArgs?.days).toBe(10)
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes a valid comparison interval for a running investment window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'))
    try {
      getBucketComparisonMock.mockClear()

      const openSettledAt = new Date('2026-03-01T06:00:00.000Z')
      const investOrderId = '00000000-0000-0000-0000-000000000321'
      const { upsertUser } = await import('@/server/store/users')
      const { getAppDb } = await import('@/server/db/appDb')
      const { syncOrderLedgerFromOrder } =
        await import('@/server/services/orderLedger')
      const { createInvestmentForBucket } =
        await import('@/server/store/investments')
      await upsertUser({ id: 'user.near', now: openSettledAt })
      const investment = await createInvestmentForBucket({
        intentsAccountId: 'user.near',
        bucketId: 'left-curve',
        now: openSettledAt,
      })
      const appDb = getAppDb()

      await appDb
        .insertInto('v2_tokens')
        .values([
          {
            token_id: 'nep141:usdt.tether-token.near',
            chain_type: 'near',
            contract_address: 'usdt.tether-token.near',
            decimals: 6,
            symbol: 'USDT',
            name: 'USDT',
            icon_url: null,
            coingecko_id: 'tether',
            source: 'manual',
            updated_at: openSettledAt.toISOString(),
          },
          {
            token_id: 'nep141:btc.omft.near',
            chain_type: 'near',
            contract_address: 'btc.omft.near',
            decimals: 8,
            symbol: 'BTC',
            name: 'BTC',
            icon_url: null,
            coingecko_id: 'bitcoin',
            source: 'manual',
            updated_at: openSettledAt.toISOString(),
          },
        ])
        .onConflict((oc) => oc.column('token_id').doNothing())
        .execute()

      const investOrder: Order = {
        id: investOrderId,
        investmentId: investment.id,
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
      const { markRunningFromOrder } =
        await import('@/server/store/investments')
      await markRunningFromOrder({
        investmentId: investment.id,
        order: investOrder,
        now: openSettledAt,
      })
      await syncOrderLedgerFromOrder({ order: investOrder })

      const trpc = createTRPCRouter({ portfolio: portfolioRouter })
      const caller = trpc.createCaller(makeTestContext())
      await caller.portfolio.getInvestmentPage({
        investmentId: investment.id,
      })

      expect(getBucketComparisonMock).toHaveBeenCalled()
      const comparisonArgs = getBucketComparisonMock.mock.calls.at(-1)?.[0]
      expect(['hour', 'day']).toContain(comparisonArgs?.interval)
    } finally {
      vi.useRealTimers()
    }
  })

  it('deduplicates comparison components from running order legs', async () => {
    getBucketComparisonMock.mockClear()

    const now = new Date('2026-03-02T06:00:00.000Z')
    const investOrderId = '00000000-0000-0000-0000-000000000329'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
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
            weightBps: 3000,
            spendAmount: '30',
            spendAmountUsd: '30',
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 2000,
            spendAmount: '20',
            spendAmountUsd: '20',
          },
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 4000,
            spendAmount: '40',
            spendAmountUsd: '40',
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 1000,
            spendAmount: '10',
            spendAmountUsd: '10',
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: now,
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '30000000',
          amountInFormatted: '30',
          minAmountOut: '1',
          amountOutFormatted: '0.0003',
          status: 'SUCCESS',
          updatedAt: now,
        },
        {
          destinationAssetId: 'nep141:eth.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '20000000',
          amountInFormatted: '20',
          minAmountOut: '1',
          amountOutFormatted: '0.02',
          status: 'SUCCESS',
          updatedAt: now,
        },
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '40000000',
          amountInFormatted: '40',
          minAmountOut: '1',
          amountOutFormatted: '0.0004',
          status: 'SUCCESS',
          updatedAt: now,
        },
        {
          destinationAssetId: 'nep141:eth.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '10000000',
          amountInFormatted: '10',
          minAmountOut: '1',
          amountOutFormatted: '0.01',
          status: 'SUCCESS',
          updatedAt: now,
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())
    await caller.portfolio.getInvestmentPage({
      investmentId: investment.id,
    })

    expect(getBucketComparisonMock).toHaveBeenCalled()
    const comparisonArgs = getBucketComparisonMock.mock.calls.at(-1)?.[0]
    expect(
      comparisonArgs?.bucket.components.map((component) => ({
        assetId: component.assetId,
        weightBps: component.weightBps,
      })),
    ).toEqual([
      { assetId: 'nep141:btc.omft.near', weightBps: 7000 },
      { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
    ])
  })

  it('keeps getInvestmentPage read-only and does not reconcile stale ledger rows', async () => {
    const now = new Date('2026-03-04T00:00:00.000Z')
    const intentsAccountId = 'stale-ledger-user.near'
    const investOrderId = '00000000-0000-0000-0000-000000000371'
    const ledgerTransactionId = '00000000-0000-0000-0000-000000000381'
    const fundingTokenId = 'nep141:usdt.tether-token.near'
    const destinationTokenId = 'nep141:btc.omft.near'
    const staleAliasTokenId = '1cs_v1:sol:spl:legacy-btc-alias'
    const sourceRef = `order:${investOrderId}:leg:0`

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId, now })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId,
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: destinationTokenId,
            weightBps: 10_000,
            spendAmount: '100',
            spendAmountUsd: '100',
            estimatedOutAmount: '100000',
            estimatedOutAmountFormatted: '0.001',
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: now,
      swapLegs: [
        {
          destinationAssetId: destinationTokenId,
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId,
          amountIn: '100000000',
          amountInFormatted: '100',
          minAmountOut: '90000',
          amountOutFormatted: '0.001',
          status: 'SUCCESS',
          updatedAt: now,
          swapDetails: {
            amountIn: '100000000',
            amountOut: '100000',
            intentHashes: ['intent_stale'],
            nearTxHashes: ['near_tx_stale'],
          },
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })

    await appDb
      .insertInto('v2_tokens')
      .values([
        {
          token_id: fundingTokenId,
          chain_type: 'near',
          contract_address: 'usdt.tether-token.near',
          decimals: 6,
          symbol: 'USDT',
          name: 'USDT',
          icon_url: null,
          coingecko_id: null,
          source: 'manual',
          updated_at: now.toISOString(),
        },
        {
          token_id: destinationTokenId,
          chain_type: 'near',
          contract_address: 'btc.omft.near',
          decimals: 8,
          symbol: 'BTC',
          name: 'BTC',
          icon_url: null,
          coingecko_id: null,
          source: 'manual',
          updated_at: now.toISOString(),
        },
        {
          token_id: staleAliasTokenId,
          chain_type: 'solana',
          contract_address: null,
          decimals: 8,
          symbol: 'BTC',
          name: 'BTC',
          icon_url: null,
          coingecko_id: null,
          source: 'manual',
          updated_at: now.toISOString(),
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    await appDb
      .insertInto('v2_ledger_transactions')
      .values({
        id: ledgerTransactionId,
        user_id: intentsAccountId,
        occurred_at: now.toISOString(),
        source: 'order',
        source_ref: sourceRef,
        order_id: investOrderId,
        intent_hash: 'intent_stale',
        tx_hash: 'near_tx_stale',
        block_height: 1,
        block_timestamp: now.toISOString(),
        is_provisional: false,
        metadata: {
          order_kind: 'INVEST',
          leg_index: 0,
          funding_token_id: fundingTokenId,
          destination_token_id: destinationTokenId,
        },
      })
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000000391',
          ledger_transaction_id: ledgerTransactionId,
          token_id: fundingTokenId,
          delta_base: '-100000000',
          delta_usd: null,
          created_at: now.toISOString(),
        },
        {
          id: '00000000-0000-0000-0000-000000000392',
          ledger_transaction_id: ledgerTransactionId,
          token_id: destinationTokenId,
          delta_base: '100000',
          delta_usd: null,
          created_at: now.toISOString(),
        },
        {
          id: '00000000-0000-0000-0000-000000000393',
          ledger_transaction_id: ledgerTransactionId,
          token_id: staleAliasTokenId,
          delta_base: '100000',
          delta_usd: null,
          created_at: now.toISOString(),
        },
      ])
      .execute()

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())
    await caller.portfolio.getInvestmentPage({
      investmentId: investment.id,
    })

    const entries = await appDb
      .selectFrom('v2_ledger_entries')
      .select(['token_id', 'delta_base'])
      .where('ledger_transaction_id', '=', ledgerTransactionId)
      .orderBy('token_id', 'asc')
      .execute()

    expect(entries).toEqual([
      { token_id: staleAliasTokenId, delta_base: '100000' },
      { token_id: destinationTokenId, delta_base: '100000' },
      { token_id: fundingTokenId, delta_base: '-100000000' },
    ])
  })

  it('returns walletless now quote for running investments', async () => {
    oneClickQuoteMock.mockClear()

    const now = new Date('2026-03-02T00:00:00.000Z')
    const investOrderId = '00000000-0000-0000-0000-000000000331'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')
    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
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
      openSettledAt: now,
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
          updatedAt: now,
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })
    await syncOrderLedgerFromOrder({ order: investOrder })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.portfolio.getInvestmentNowQuote({
      investmentId: investment.id,
    })

    expect(res).toBeTruthy()
    expect(res?.quotePreview.kind).toBe('EXIT')
    expect(res?.quotePreview.legs.length).toBe(1)
    expect(res?.exitToTokenId).toBe('nep141:usdt.tether-token.near')
    expect(oneClickQuoteMock).toHaveBeenCalled()
    const firstBody = oneClickQuoteMock.mock.calls[0]?.[0]
    expect(firstBody?.dry).toBe(true)
    expect(firstBody?.recipient).toBe('user.near')
  })

  it('returns skipped BTC metadata and current holdings for partial now quotes', async () => {
    oneClickQuoteMock.mockReset()
    oneClickQuoteMock.mockImplementation(async (body) => {
      if (body?.originAsset === 'nep141:btc.omft.near') {
        throw makeBridgeAmountTooLowError('10000')
      }

      return {
        correlationId: 'cid_eth',
        timestamp: '2026-03-02T12:00:00.000Z',
        signature: 'sig_eth',
        quote: {
          amountIn: '100000',
          amountInFormatted: '0.001',
          amountInUsd: '2.00',
          amountOut: '1990000',
          amountOutFormatted: '1.99',
          amountOutUsd: '1.99',
          minAmountOut: '1900000',
          timeEstimate: 30,
        },
      }
    })

    const now = new Date('2026-03-02T12:00:00.000Z')
    const investOrderId = '00000000-0000-0000-0000-000000000341'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')
    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '7',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5_000,
            spendAmount: '5',
            spendAmountUsd: '5',
            estimatedOutAmount: '7139',
            estimatedOutAmountFormatted: '0.00007139',
            token: { symbol: 'BTC' },
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 5_000,
            spendAmount: '2',
            spendAmountUsd: '2',
            estimatedOutAmount: '100000',
            estimatedOutAmountFormatted: '0.001',
            token: { symbol: 'ETH' },
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: now,
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '5000000',
          amountInFormatted: '5',
          minAmountOut: '7000',
          amountOutFormatted: '0.00007139',
          status: 'SUCCESS',
          updatedAt: now,
          executedOutAmount: '7139',
          executedOutAmountFormatted: '0.00007139',
        },
        {
          destinationAssetId: 'nep141:eth.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '2000000',
          amountInFormatted: '2',
          minAmountOut: '90000',
          amountOutFormatted: '0.001',
          status: 'SUCCESS',
          updatedAt: now,
          executedOutAmount: '100000',
          executedOutAmountFormatted: '0.001',
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })
    await syncOrderLedgerFromOrder({ order: investOrder })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const nowQuote = await caller.portfolio.getInvestmentNowQuote({
      investmentId: investment.id,
    })
    expect(nowQuote).toBeTruthy()
    expect(nowQuote?.quotePreview.legs.map((leg) => leg.assetId)).toEqual([
      'nep141:eth.omft.near',
    ])
    expect(nowQuote?.skippedLegCount).toBe(1)
    expect(nowQuote?.skippedLegs).toEqual([
      expect.objectContaining({
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        amountBase: '7139',
        reason: 'TOO_SMALL_OR_UNROUTABLE',
      }),
    ])

    const page = await caller.portfolio.getInvestmentPage({
      investmentId: investment.id,
    })
    expect(page?.currentHoldings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assetId: 'nep141:btc.omft.near',
          amountFormatted: '0.00007139',
          valueUsd: expect.any(Number),
        }),
        expect.objectContaining({
          assetId: 'nep141:eth.omft.near',
          amountFormatted: '0.001',
          valueUsd: expect.any(Number),
        }),
      ]),
    )
  })

  it('uses ledger-backed post-rebalance holdings for walletless now quotes', async () => {
    oneClickQuoteMock.mockReset()
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_rebalance',
      timestamp: '2026-03-02T00:00:00.000Z',
      signature: 'sig_rebalance',
      quote: {
        amountIn: '100000',
        amountInFormatted: '0.001',
        amountInUsd: '100',
        amountOut: '1000000',
        amountOutFormatted: '1',
        amountOutUsd: '1',
        minAmountOut: '900000',
        timeEstimate: 30,
      },
    })
    oneClickTokensMock.mockResolvedValue([
      {
        assetId: 'nep141:usdt.tether-token.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'USDT',
        price: 1,
        priceUpdatedAt: '2026-03-02T00:00:00.000Z',
      },
      {
        assetId: 'nep141:btc.omft.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'BTC',
        price: 100_000,
        priceUpdatedAt: '2026-03-02T00:00:00.000Z',
      },
      {
        assetId: 'nep141:eth.omft.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'ETH',
        price: 2_000,
        priceUpdatedAt: '2026-03-02T00:00:00.000Z',
      },
    ])

    const now = new Date('2026-03-02T12:00:00.000Z')
    const investOrderId = '00000000-0000-0000-0000-000000000334'
    const rebalanceOrderId = '00000000-0000-0000-0000-000000000335'
    const { upsertUser } = await import('@/server/store/users')
    const { getAppDb } = await import('@/server/db/appDb')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')

    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })
    const appDb = getAppDb()

    await appDb
      .insertInto('v2_tokens')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
          chain_type: 'near',
          contract_address: 'usdt.tether-token.near',
          decimals: 6,
          symbol: 'USDT',
          name: 'USDT',
          icon_url: null,
          coingecko_id: 'tether',
          source: 'manual',
          updated_at: now.toISOString(),
        },
        {
          token_id: 'nep141:btc.omft.near',
          chain_type: 'near',
          contract_address: 'btc.omft.near',
          decimals: 8,
          symbol: 'BTC',
          name: 'BTC',
          icon_url: null,
          coingecko_id: 'bitcoin',
          source: 'manual',
          updated_at: now.toISOString(),
        },
        {
          token_id: 'nep141:eth.omft.near',
          chain_type: 'near',
          contract_address: 'eth.omft.near',
          decimals: 8,
          symbol: 'ETH',
          name: 'ETH',
          icon_url: null,
          coingecko_id: 'ethereum',
          source: 'manual',
          updated_at: now.toISOString(),
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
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
      openSettledAt: now,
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
          updatedAt: now,
        },
      ],
    }

    const rebalanceOrder: Order = {
      id: rebalanceOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: new Date('2026-03-03T00:00:00.000Z'),
      updatedAt: new Date('2026-03-03T00:00:00.000Z'),
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:btc.omft.near',
        kind: 'REBALANCE',
        spendAmount: '0.0004',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:eth.omft.near',
            originAssetId: 'nep141:btc.omft.near',
            weightBps: 5_000,
            spendAmount: '0.0004',
            spendAmountUsd: '40',
            estimatedOutAmount: '900000',
            estimatedOutAmountFormatted: '0.009',
            token: { symbol: 'ETH' },
            originToken: { symbol: 'BTC' },
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: new Date('2026-03-03T00:00:00.000Z'),
      swapLegs: [
        {
          destinationAssetId: 'nep141:eth.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '40000',
          amountInFormatted: '0.0004',
          minAmountOut: '850000',
          amountOutFormatted: '0.009',
          status: 'SUCCESS',
          updatedAt: new Date('2026-03-03T00:00:00.000Z'),
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await upsertMockOrder(rebalanceOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })
    await syncOrderLedgerFromOrder({ order: investOrder })
    await syncOrderLedgerFromOrder({ order: rebalanceOrder })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.portfolio.getInvestmentNowQuote({
      investmentId: investment.id,
    })

    expect(res).toBeTruthy()
    expect(res?.quotePreview.legs.map((leg) => leg.assetId)).toEqual([
      'nep141:btc.omft.near',
      'nep141:eth.omft.near',
    ])
    expect(oneClickQuoteMock).toHaveBeenCalledTimes(2)
    expect(
      oneClickQuoteMock.mock.calls.map((call) => call[0]?.originAsset),
    ).toEqual(['nep141:btc.omft.near', 'nep141:eth.omft.near'])
  })

  it('returns null now quote when running investment has an active order', async () => {
    oneClickQuoteMock.mockClear()

    const now = new Date('2026-03-03T00:00:00.000Z')
    const investOrderId = '00000000-0000-0000-0000-000000000332'
    const activeOrderId = '00000000-0000-0000-0000-000000000333'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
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
      openSettledAt: now,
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
          updatedAt: now,
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })
    await upsertMockOrder({
      id: activeOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'PROCESSING',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:btc.omft.near',
        kind: 'EXIT',
        exitForOrderId: investOrderId,
        spendAmount: 'ALL',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '0.001',
            spendAmountUsd: '100',
            estimatedOutAmount: '100000000',
            estimatedOutAmountFormatted: '100',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:usdt.tether-token.near',
          depositAddress: 'user.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '100000',
          amountInFormatted: '0.001',
          minAmountOut: '90000000',
          amountOutFormatted: '100',
          status: 'PROCESSING',
          updatedAt: now,
        },
      ],
    })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.portfolio.getInvestmentNowQuote({
      investmentId: investment.id,
    })

    expect(res).toBeNull()
    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('returns canonical close requirements from executed settled amounts', async () => {
    const now = new Date('2026-03-05T00:00:00.000Z')
    const intentsAccountId = 'close-requirements-user.near'
    const investOrderId = '00000000-0000-0000-0000-000000000391'

    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')

    await upsertUser({ id: intentsAccountId, now })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: '1cs_v1:near:nep141:btc.omft.near',
            weightBps: 5000,
            spendAmount: '50',
            spendAmountUsd: '50',
            estimatedOutAmount: '1000',
            estimatedOutAmountFormatted: '0.00001',
          },
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5000,
            spendAmount: '50',
            spendAmountUsd: '50',
            estimatedOutAmount: '2000',
            estimatedOutAmountFormatted: '0.00002',
          },
        ],
        disclaimer: 'test',
      },
      openSettledAt: now,
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit-a.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '50000000',
          amountInFormatted: '50',
          minAmountOut: '1',
          amountOutFormatted: '0.0009',
          executedOutAmount: '90',
          executedOutAmountFormatted: '0.0000009',
          status: 'SUCCESS',
          updatedAt: now,
          swapDetails: {
            amountIn: '50000000',
            amountInFormatted: '50',
            amountOut: '90',
            amountOutFormatted: '0.0000009',
          },
        },
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit-b.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '50000000',
          amountInFormatted: '50',
          minAmountOut: '1',
          amountOutFormatted: '0.0018',
          executedOutAmount: '180',
          executedOutAmountFormatted: '0.0000018',
          status: 'SUCCESS',
          updatedAt: now,
          swapDetails: {
            amountIn: '50000000',
            amountInFormatted: '50',
            amountOut: '180',
            amountOutFormatted: '0.0000018',
          },
        },
      ],
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now,
    })
    await syncOrderLedgerFromOrder({ order: investOrder })

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.getInvestmentPage({
      investmentId: investment.id,
    })

    expect(res).toBeTruthy()
    expect(res?.closeRequirements).toMatchObject({
      unavailableReason: null,
      requirements: [
        {
          assetId: 'nep141:btc.omft.near',
          amountBase: '270',
          token: { symbol: 'BTC' },
        },
      ],
    })
    expect(res?.closeRequirements?.requirements).toHaveLength(1)
  })
})
