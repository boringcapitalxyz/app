import { authIdentity } from '@defuse-protocol/internal-utils'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { ordersRouter } from './orders'

import type { Order } from '@/shared/domain/types'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'
import { HTTPError } from '@/server/lib/http'

const { oneClickQuoteMock } = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickTokens: vi.fn(() => [
    {
      assetId: 'nep141:usdt.tether-token.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDT',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

function mockQuoteSuccess() {
  oneClickQuoteMock.mockResolvedValue({
    correlationId: 'cid_1',
    timestamp: '2026-01-01T00:00:00.000Z',
    signature: 'sig_1',
    quote: {
      amountIn: '1000000',
      amountInFormatted: '1',
      amountInUsd: '1.00',
      minAmountIn: '1000000',
      amountOut: '100',
      amountOutFormatted: '0.000001',
      amountOutUsd: '0.50',
      minAmountOut: '90',
      timeEstimate: 30,
    },
  })
}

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

function buildOpenSuccessOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  now?: Date
}): Order {
  const now = args.now ?? new Date('2026-02-01T00:00:00.000Z')
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST',
      spendAmount: '1',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '1',
          estimatedOutAmount: '100',
        },
      ],
      disclaimer: 'test order',
    },
    swapLegs: [
      {
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'intents.demo.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '90',
        amountOutFormatted: '0.000001',
        status: 'SUCCESS',
      },
    ],
    openSettledAt: now,
    openIntentHash: 'intent-hash',
    openTxHash: 'tx-hash',
  }
}

describe('ordersRouter.preview (appFees)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()

    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_orders_fees' })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    process.env.ONECLICK_APP_FEE_RECIPIENT = 'fees.near'
    process.env.ONECLICK_APP_FEE_BPS = '50'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    mockQuoteSuccess()
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('includes appFees in 1Click quote requests when configured', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.orders.preview({
      kind: 'INVEST',
      bucketId: 'left-curve',
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      intentsAccountId: 'user.near',
    })

    expect(oneClickQuoteMock).toHaveBeenCalled()

    const firstBody = oneClickQuoteMock.mock.calls[0]?.[0]
    expect(firstBody?.appFees).toEqual([{ recipient: 'fees.near', fee: 50 }])
  })

  it('returns guided invest-preview messaging for tiny or unroutable legs', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()
    oneClickQuoteMock.mockRejectedValueOnce(
      new HTTPError({
        message:
          'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: Failed to get quote correlationId=abc',
        status: 400,
        statusText: 'Bad Request',
        url: 'https://1click.chaindefuser.com/v0/quote',
      }),
    )

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'INVEST',
        bucketId: 'left-curve',
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'user.near',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'QUOTE',
            reason: 'ROUTE_AMOUNT_TOO_SMALL',
          },
          debug: {
            affectedRoutes: ['nep141:btc.omft.near'],
          },
        },
      },
    })
  })

  it('returns no-liquidity invest-preview messaging with failed symbols', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()
    oneClickQuoteMock.mockRejectedValueOnce(
      new HTTPError({
        message:
          'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: No liquidity available correlationId=abc',
        status: 400,
        statusText: 'Bad Request',
        url: 'https://1click.chaindefuser.com/v0/quote',
      }),
    )

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'INVEST',
        bucketId: 'left-curve',
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'user.near',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'QUOTE',
            reason: 'NO_LIQUIDITY',
          },
          debug: {
            liquiditySymbols: ['nep141:btc.omft.near'],
            affectedRoutes: ['nep141:btc.omft.near'],
          },
        },
      },
    })
  })

  it('uses investment snapshot bucket version when previewing OPEN investments', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()

    const { getAppDb } = await import('@/server/db/appDb')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: 'user.near' })

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      bucketVersion: 1,
      componentsSnapshot: [
        { assetId: 'nep141:btc.omft.near', weightBps: 7_000 },
        { assetId: 'nep141:eth.omft.near', weightBps: 3_000 },
      ],
    })

    const appDb = getAppDb()
    const nowIso = new Date('2026-01-02T00:00:00.000Z').toISOString()
    await appDb
      .insertInto('bucket_versions')
      .values({
        bucket_id: 'left-curve',
        version: 2,
        name: 'Left-curve',
        description: 'Blue-chip majors for the simple investor.',
        risk_tag: 'medium',
        compare_days: 365,
        default_funding_token_id: null,
        default_spend_amount: '0',
        default_slippage_bps: 50,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .execute()
    await appDb
      .insertInto('bucket_version_components')
      .values([
        {
          bucket_id: 'left-curve',
          version: 2,
          asset_id: 'nep141:sol.omft.near',
          weight_bps: 6_000,
          sort_order: 0,
        },
        {
          bucket_id: 'left-curve',
          version: 2,
          asset_id: 'nep141:xrp.omft.near',
          weight_bps: 4_000,
          sort_order: 1,
        },
      ])
      .execute()

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'INVEST',
        bucketId: 'left-curve',
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'user.near',
      }),
    ).resolves.toMatchObject({
      kind: 'INVEST',
      quotePreview: {
        bucketId: 'left-curve',
        kind: 'INVEST',
      },
    })

    const destinationAssets = oneClickQuoteMock.mock.calls.map(
      (call) => call[0]?.destinationAsset,
    )
    expect(destinationAssets).toEqual(
      expect.arrayContaining(['nep141:btc.omft.near', 'nep141:eth.omft.near']),
    )
    expect(destinationAssets).not.toContain('nep141:sol.omft.near')
    expect(destinationAssets).not.toContain('nep141:xrp.omft.near')
  })

  it('rejects preview when investment owner does not match intents account', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()

    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: 'owner.near' })
    await upsertUser({ id: 'other.near' })

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'owner.near',
      bucketId: 'left-curve',
    })

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'INVEST',
        bucketId: 'left-curve',
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'other.near',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'INVESTMENT',
            reason: 'OWNER_MISMATCH',
          },
          debug: {
            entityId: investment.id,
          },
        },
      },
    })
    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('rejects preview for non-OPEN investments', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()

    const { getAppDb } = await import('@/server/db/appDb')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: 'user.near' })

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
    })

    await getAppDb()
      .updateTable('investments')
      .set({
        status: 'RUNNING',
        open_order_id: '00000000-0000-0000-0000-000000000901',
      })
      .where('id', '=', investment.id)
      .execute()

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'INVEST',
        bucketId: 'left-curve',
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'user.near',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'INVESTMENT',
            reason: 'STATE_OPEN_REQUIRED',
          },
          debug: {
            entityId: investment.id,
          },
        },
      },
    })
    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('supports EXIT preview through unified orders.preview', async () => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()

    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { upsertUser } = await import('@/server/store/users')

    const ownerAddress = 'preview-exit-owner.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    await upsertUser({ id: intentsAccountId })

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })
    const openOrder = buildOpenSuccessOrder({
      id: crypto.randomUUID(),
      investmentId: investment.id,
      intentsAccountId,
    })
    await upsertMockOrder(openOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: openOrder,
    })
    await syncOrderLedgerFromOrder({ order: openOrder })

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        kind: 'EXIT',
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
        userAddress: ownerAddress,
        userChainType: 'near',
      }),
    ).resolves.toMatchObject({
      kind: 'EXIT',
      quotePreview: {
        kind: 'EXIT',
      },
    })

    const firstBody = oneClickQuoteMock.mock.calls[0]?.[0]
    expect(firstBody?.appFees).toEqual([{ recipient: 'fees.near', fee: 50 }])
  })
})
