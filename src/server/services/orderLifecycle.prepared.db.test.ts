// @vitest-environment node
import { authIdentity } from '@defuse-protocol/internal-utils'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'
import { isAppError } from '@/server/lib/errors/appError'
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
      icon: 'https://example.com/usdt.png',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:btc.omft.near',
      decimals: 8,
      blockchain: 'near',
      symbol: 'BTC',
      icon: 'https://example.com/btc.png',
      price: 100_000,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:eth.omft.near',
      decimals: 18,
      blockchain: 'near',
      symbol: 'ETH',
      icon: 'https://example.com/eth.png',
      price: 3_000,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: '1cs_v1:sol:spl:A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS',
      decimals: 8,
      blockchain: 'sol',
      symbol: 'ZEC',
      price: 25,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

function mockQuoteSuccess() {
  oneClickQuoteMock.mockResolvedValue(buildQuoteResponse())
}

function buildQuoteResponse(overrides?: {
  amountIn?: string
  amountInFormatted?: string
  amountInUsd?: string
  amountOut?: string
  amountOutFormatted?: string
  amountOutUsd?: string
  minAmountOut?: string
}) {
  return {
    correlationId: 'cid-prepared-order',
    timestamp: '2026-01-01T00:00:00.000Z',
    signature: 'sig-prepared-order',
    quote: {
      depositAddress: 'deposit.intents.near',
      depositMemo: 'memo',
      amountIn: overrides?.amountIn ?? '1000000',
      amountInFormatted: overrides?.amountInFormatted ?? '1',
      amountInUsd: overrides?.amountInUsd ?? '1.00',
      minAmountIn: '1000000',
      amountOut: overrides?.amountOut ?? '100',
      amountOutFormatted: overrides?.amountOutFormatted ?? '0.000001',
      amountOutUsd: overrides?.amountOutUsd ?? '0.50',
      minAmountOut: overrides?.minAmountOut ?? '90',
      timeEstimate: 30,
    },
  }
}

function buildOpenSuccessOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  status?: Order['status']
  now?: Date
  quoteLegs?: Order['quote']['legs']
  swapLegs?: Order['swapLegs']
}): Order {
  const now = args.now ?? new Date('2026-02-01T00:00:00.000Z')
  const status = args.status ?? 'SUCCESS'
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status,
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST',
      spendAmount: '1',
      slippageBps: 50,
      legs: args.quoteLegs ?? [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '1',
          estimatedOutAmount: '100',
          estimatedOutAmountFormatted: '0.000001',
        },
      ],
      disclaimer: 'test order',
    },
    swapLegs: args.swapLegs ?? [
      {
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'intents.demo.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '90',
        amountOutFormatted: '0.000001',
        status,
      },
    ],
    ...(status === 'SUCCESS'
      ? {
          openSettledAt: now,
          openIntentHash: 'intent-hash',
          openTxHash: 'tx-hash',
        }
      : {}),
  }
}

function makeBridgeAmountTooLowError(minAmountBase: string): HTTPError {
  return new HTTPError({
    message: `HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: Amount is too low for bridge, try at least ${minAmountBase}`,
    status: 400,
    statusText: 'Bad Request',
    url: 'https://1click.chaindefuser.com/v0/quote',
  })
}

function makeNoLiquidityError(): HTTPError {
  return new HTTPError({
    message:
      'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: No liquidity available',
    status: 400,
    statusText: 'Bad Request',
    url: 'https://1click.chaindefuser.com/v0/quote',
  })
}

async function createOwnerInvestment(args: {
  ownerAddress: string
  bucketId?: string
}) {
  const { createInvestmentForBucket } =
    await import('@/server/store/investments')
  const { upsertUser } = await import('@/server/store/users')

  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    args.ownerAddress,
    'near',
  )

  await upsertUser({ id: intentsAccountId })

  const investment = await createInvestmentForBucket({
    intentsAccountId,
    bucketId: args.bucketId ?? 'left-curve',
  })

  return {
    intentsAccountId,
    investment,
  }
}

async function createRunningInvestment(args: {
  ownerAddress: string
  openOrder?: {
    quoteLegs?: Order['quote']['legs']
    swapLegs?: Order['swapLegs']
  }
}) {
  const { markRunningFromOrder } = await import('@/server/store/investments')
  const { upsertMockOrder } = await import('@/server/store/orders')
  const { syncOrderLedgerFromOrder } =
    await import('@/server/services/orderLedger')

  const { investment, intentsAccountId } = await createOwnerInvestment({
    ownerAddress: args.ownerAddress,
  })

  const openOrder = buildOpenSuccessOrder({
    id: crypto.randomUUID(),
    investmentId: investment.id,
    intentsAccountId,
    quoteLegs: args.openOrder?.quoteLegs,
    swapLegs: args.openOrder?.swapLegs,
  })

  await upsertMockOrder(openOrder)
  await markRunningFromOrder({
    investmentId: investment.id,
    order: openOrder,
  })
  await syncOrderLedgerFromOrder({ order: openOrder })

  return {
    intentsAccountId,
    investment,
    openOrder,
  }
}

describe('prepared order lifecycle', { timeout: 20_000 }, () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_prepared_order_lifecycle',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  }, 120_000)

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 120_000)

  beforeEach(() => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()
  })

  it('prepareInvest creates a draft and does not insert bucket_orders', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'prepare-invest-owner.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const appDb = getAppDb()
    const orders = await appDb
      .selectFrom('bucket_orders')
      .select(['id'])
      .where('investment_id', '=', investment.id)
      .execute()

    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id', 'investment_id', 'kind'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()

    expect(orders).toHaveLength(0)
    expect(draftRow).toEqual({
      id: draft.draftExecutionId,
      investment_id: investment.id,
      kind: 'INVEST',
    })
  })

  it('prepareInvest returns no-liquidity guidance with failed symbols', async () => {
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'prepare-invest-no-liquidity-owner.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    oneClickQuoteMock.mockRejectedValueOnce(makeNoLiquidityError())

    await expect(
      prepareInvestOrder(
        {
          investmentId: investment.id,
          funding: {
            mode: 'SINGLE',
            fundingTokenId: 'nep141:usdt.tether-token.near',
          },
          spendAmount: '1',
          slippageBps: 50,
        },
        {
          intentsAccountId,
          userChainType: 'near',
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'QUOTE',
        reason: 'NO_LIQUIDITY',
      })
      expect(error.appError.debug.liquiditySymbols).toEqual(['BTC'])
      expect(error.appError.debug.affectedRoutes).toEqual([
        'nep141:btc.omft.near',
      ])
      return true
    })
  })

  it('prepareExit creates a draft and does not insert a new bucket_order', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-owner.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    const appDb = getAppDb()
    const beforeCount = await appDb
      .selectFrom('bucket_orders')
      .select(({ fn }) => fn.count<string>('id').as('count'))
      .where('investment_id', '=', investment.id)
      .executeTakeFirstOrThrow()

    const draft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const afterCount = await appDb
      .selectFrom('bucket_orders')
      .select(({ fn }) => fn.count<string>('id').as('count'))
      .where('investment_id', '=', investment.id)
      .executeTakeFirstOrThrow()

    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id', 'investment_id', 'kind'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()

    expect(Number(afterCount.count)).toBe(Number(beforeCount.count))
    expect(draftRow?.kind).toBe('EXIT')
  })

  it('prepareExit reuses the same live matching EXIT draft when retried', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-resume.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    const firstDraft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const quoteCallsAfterFirst = oneClickQuoteMock.mock.calls.length

    const secondDraft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const appDb = getAppDb()
    const draftRows = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('investment_id', '=', investment.id)
      .execute()

    expect(secondDraft.draftExecutionId).toBe(firstDraft.draftExecutionId)
    expect(oneClickQuoteMock.mock.calls.length).toBe(quoteCallsAfterFirst)
    expect(draftRows).toEqual([{ id: firstDraft.draftExecutionId }])
  })

  it('prepareExit blocks when a different live close draft is already reserved', async () => {
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-conflicting-live-draft.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    await expect(
      prepareExitOrder(
        {
          investmentId: investment.id,
          exitToTokenId: 'nep141:usdt.tether-token.near',
          slippageBps: 75,
        },
        {
          intentsAccountId,
          userChainType: 'near',
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      expect(error.appError.user.message).toBe(
        'A different close order is already in progress. Retry with the same close settings to resume it.',
      )
      return true
    })
  })

  it('previewExit returns explicit skipped legs and does not persist a draft', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { previewExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'preview-exit-owner.near'
    const { investment } = await createRunningInvestment({
      ownerAddress,
      openOrder: {
        quoteLegs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5000,
            spendAmount: '1',
            estimatedOutAmount: '5570',
            token: {
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
            },
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 5000,
            spendAmount: '1',
            estimatedOutAmount: '1000000000000000',
            token: {
              symbol: 'ETH',
              icon: 'https://example.com/eth.png',
            },
          },
        ],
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
          {
            destinationAssetId: 'nep141:eth.omft.near',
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
      },
    })

    oneClickQuoteMock
      .mockRejectedValueOnce(makeBridgeAmountTooLowError('10000'))
      .mockResolvedValueOnce(
        buildQuoteResponse({
          amountIn: '1000000000000000',
          amountInFormatted: '0.001',
          amountInUsd: '3.10',
          amountOut: '3099999',
          amountOutFormatted: '3.099999',
          amountOutUsd: '3.09',
        }),
      )

    const preview = await previewExitOrder({
      investmentId: investment.id,
      exitToTokenId: 'nep141:usdt.tether-token.near',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    expect(preview.quotePreview.kind).toBe('EXIT')
    expect(preview.quotePreview.legs).toHaveLength(1)
    expect(preview.quotePreview.legs[0]?.assetId).toBe('nep141:eth.omft.near')
    expect(oneClickQuoteMock).toHaveBeenCalledTimes(2)
    expect(preview.includedLegs).toEqual([
      expect.objectContaining({
        assetId: 'nep141:eth.omft.near',
        symbol: 'ETH',
        icon: expect.any(String),
        amountBase: '1000000000000000',
      }),
    ])
    expect(preview.includedLegs[0]?.weightBps).toBeGreaterThan(0)
    expect(preview.skippedLegCount).toBe(1)
    expect(preview.skippedLegs).toEqual([
      expect.objectContaining({
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: expect.any(String),
        amountBase: '5570',
        reason: 'TOO_SMALL_OR_UNROUTABLE',
      }),
    ])
    expect(preview.skippedLegs[0]?.weightBps).toBeGreaterThan(0)

    const appDb = getAppDb()
    const draftCount = await appDb
      .selectFrom('order_execution_drafts')
      .select(({ fn }) => fn.count<string>('id').as('count'))
      .where('investment_id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(Number(draftCount.count)).toBe(0)
  })

  it('previewExit fails when every leg is too small or unroutable', async () => {
    const { previewExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'preview-exit-too-small-owner.near'
    const { investment } = await createRunningInvestment({ ownerAddress })

    oneClickQuoteMock.mockRejectedValue(makeBridgeAmountTooLowError('10000'))

    await expect(
      previewExitOrder({
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
        userAddress: ownerAddress,
        userChainType: 'near',
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'QUOTE',
        reason: 'ROUTE_AMOUNT_TOO_SMALL',
      })
      expect(error.internalDebug).toMatchObject({
        input: {
          amountFailure: {
            kind: 'MIN_BRIDGE_AMOUNT',
            minimumBase: '10000',
            minimumDisplayAmount: '10000',
          },
        },
      })
      return true
    })
  })

  it('previewExit canonicalizes legacy 1cs component IDs before quote', async () => {
    const { previewExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'preview-exit-canonical-owner.near'
    const legacyZecId =
      '1cs_v1:sol:spl:A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS'

    const { investment } = await createRunningInvestment({
      ownerAddress,
      openOrder: {
        quoteLegs: [
          {
            assetId: legacyZecId,
            weightBps: 10_000,
            spendAmount: '1',
            estimatedOutAmount: '3256967',
            token: { symbol: 'ZEC' },
          },
        ],
        swapLegs: [
          {
            destinationAssetId: legacyZecId,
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
      },
    })

    const preview = await previewExitOrder({
      investmentId: investment.id,
      exitToTokenId: 'nep141:usdt.tether-token.near',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    const firstQuotePayload = oneClickQuoteMock.mock.calls[0]?.[0] as
      | { originAsset?: string }
      | undefined

    expect(firstQuotePayload?.originAsset).toBe('nep141:zec.omft.near')
    expect(preview.quotePreview.legs[0]?.assetId).toBe('nep141:zec.omft.near')
    expect(preview.includedLegs[0]?.assetId).toBe('nep141:zec.omft.near')
  })

  it('finalizePreparedDraft creates order + pending link atomically', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-owner.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const finalized = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    const appDb = getAppDb()

    const quotes = await appDb
      .selectFrom('v2_order_leg_quotes')
      .innerJoin(
        'bucket_order_legs',
        'bucket_order_legs.id',
        'v2_order_leg_quotes.bucket_order_leg_id',
      )
      .select(['v2_order_leg_quotes.id'])
      .where('bucket_order_legs.order_id', '=', finalized.id)
      .execute()

    const activeOrderRow = await appDb
      .selectFrom('bucket_orders')
      .select(['id', 'status'])
      .where('id', '=', finalized.id)
      .executeTakeFirstOrThrow()

    expect(finalized.id).toBe(draft.draftExecutionId)
    expect(finalized.status).toBe('PENDING_DEPOSIT')
    expect(activeOrderRow).toMatchObject({
      id: finalized.id,
      status: 'PENDING_DEPOSIT',
    })
    expect(quotes.length).toBeGreaterThan(0)
  })

  it('rejects finalize for wrong owner and expired drafts', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { getInvestmentById } = await import('@/server/store/investments')

    const ownerAddress = 'finalize-owner-check.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })
    const differentIntentsAccountId = authIdentity.authHandleToIntentsUserId(
      'different-owner.near',
      'near',
    )

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    await expect(
      finalizePreparedDraft(
        {
          draftExecutionId: draft.draftExecutionId,
        },
        {
          intentsAccountId: differentIntentsAccountId,
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'INVESTMENT',
        reason: 'OWNER_MISMATCH',
      })
      expect(error.appError.debug.entityId).toBe(draft.draftExecutionId)
      return true
    })

    const appDb = getAppDb()
    await appDb
      .updateTable('order_execution_drafts')
      .set({
        expires_at: '2000-01-01T00:00:00.000Z',
      })
      .where('id', '=', draft.draftExecutionId)
      .execute()

    await expect(
      finalizePreparedDraft(
        {
          draftExecutionId: draft.draftExecutionId,
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'ORDER',
        reason: 'QUOTE_EXPIRED',
      })
      expect(error.appError.debug.entityId).toBe(draft.draftExecutionId)
      return true
    })

    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()
    const refreshedInvestment = await getInvestmentById(investment.id)
    expect(draftRow).toBeUndefined()
    expect(refreshedInvestment?.status).toBe('OPEN')
  })

  it('rejects finalize if investment already has an active order', async () => {
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { upsertMockOrder } = await import('@/server/store/orders')

    const ownerAddress = 'finalize-pending-conflict.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    await upsertMockOrder(
      buildOpenSuccessOrder({
        id: '00000000-0000-0000-0000-000000000965',
        investmentId: investment.id,
        intentsAccountId,
        status: 'PROCESSING',
      }),
    )

    await expect(
      finalizePreparedDraft(
        {
          draftExecutionId: draft.draftExecutionId,
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      return true
    })
  })

  it('cancelPreparedOrder releases pending draft reservations and allows retry', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { getInvestmentById } = await import('@/server/store/investments')
    const { cancelPreparedOrder } = await import('./orderLifecycle.prepared')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'cancel-prepared-release.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    const draft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const canceled = await cancelPreparedOrder(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    const appDb = getAppDb()
    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()
    const refreshed = await getInvestmentById(investment.id)

    expect(canceled).toEqual({
      released: true,
      reason: 'released',
    })
    expect(draftRow).toBeUndefined()
    expect(refreshed?.status).toBe('RUNNING')

    const retriedDraft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )
    expect(retriedDraft.draftExecutionId).not.toBe(draft.draftExecutionId)
  })

  it('cancelPreparedOrder is idempotent and reports finalized orders', async () => {
    const { cancelPreparedOrder, finalizePreparedDraft } =
      await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'cancel-prepared-idempotent.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const missing = await cancelPreparedOrder(
      {
        draftExecutionId: crypto.randomUUID(),
      },
      {
        intentsAccountId,
      },
    )
    expect(missing).toEqual({
      released: false,
      reason: 'not_found_or_expired',
    })

    await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    const finalized = await cancelPreparedOrder(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )
    expect(finalized).toEqual({
      released: false,
      reason: 'already_finalized',
    })
  })

  it('prepareExit replaces an expired draft with a fresh draft', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-stale-pending.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    const firstDraft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    await getAppDb()
      .updateTable('order_execution_drafts')
      .set({
        expires_at: '2000-01-01T00:00:00.000Z',
      })
      .where('id', '=', firstDraft.draftExecutionId)
      .execute()

    const secondDraft = await prepareExitOrder(
      {
        investmentId: investment.id,
        exitToTokenId: 'nep141:usdt.tether-token.near',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const draftRows = await getAppDb()
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('investment_id', '=', investment.id)
      .execute()

    expect(secondDraft.draftExecutionId).not.toBe(firstDraft.draftExecutionId)
    expect(draftRows).toEqual([{ id: secondDraft.draftExecutionId }])
  })

  it('is idempotent for repeated finalize calls', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-idempotent-owner.near'
    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress,
    })

    const draft = await prepareInvestOrder(
      {
        investmentId: investment.id,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const first = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    const second = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    const appDb = getAppDb()
    const orderRows = await appDb
      .selectFrom('bucket_orders')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .execute()

    expect(first.id).toBe(draft.draftExecutionId)
    expect(second.id).toBe(draft.draftExecutionId)
    expect(orderRows).toHaveLength(1)
  })
})
