// @vitest-environment node
import { randomUUID } from 'node:crypto'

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

import type { RebalancePlanResult } from './rebalancePlan'
import type { Order } from '@/shared/domain/types'
import { isAppError } from '@/server/lib/errors/appError'

const { buildRebalancePlanMock, oneClickQuoteMock } = vi.hoisted(() => ({
  buildRebalancePlanMock: vi.fn(),
  oneClickQuoteMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickTokens: vi.fn(() => []),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

vi.mock('./rebalancePlan', () => ({
  MIN_REBALANCE_DRIFT_USD: 5,
  buildRebalancePlan: buildRebalancePlanMock,
}))

const USDT = 'nep141:usdt.tether-token.near'
const BTC = 'nep141:btc.omft.near'
const ETH = 'nep141:eth.omft.near'

function buildQuoteResponse(overrides?: {
  amountIn?: string
  amountInFormatted?: string
  amountInUsd?: string
  amountOut?: string
  amountOutFormatted?: string
  amountOutUsd?: string
  minAmountOut?: string
  depositAddress?: string
}) {
  return {
    correlationId: 'cid-rebalance-order',
    timestamp: '2026-02-20T00:00:00.000Z',
    signature: 'sig-rebalance-order',
    quote: {
      depositAddress: overrides?.depositAddress ?? 'deposit.rebalance.near',
      depositMemo: 'rebalance-memo',
      amountIn: overrides?.amountIn ?? '30000000',
      amountInFormatted: overrides?.amountInFormatted ?? '0.3',
      amountInUsd: overrides?.amountInUsd ?? '30',
      minAmountIn: overrides?.amountIn ?? '30000000',
      amountOut: overrides?.amountOut ?? '1500000000000000000',
      amountOutFormatted: overrides?.amountOutFormatted ?? '1.5',
      amountOutUsd: overrides?.amountOutUsd ?? '30',
      minAmountOut: overrides?.minAmountOut ?? '1400000000000000000',
      timeEstimate: 30,
    },
  }
}

function buildOpenSuccessOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  now?: Date
}): Order {
  const now = args.now ?? new Date('2026-02-20T00:00:00.000Z')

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
      fundingTokenId: USDT,
      kind: 'INVEST',
      spendAmount: '100',
      slippageBps: 50,
      legs: [
        {
          assetId: BTC,
          weightBps: 10_000,
          spendAmount: '100',
          spendAmountUsd: '100',
          estimatedOutAmount: '100000000',
          estimatedOutAmountFormatted: '1',
          token: { symbol: 'BTC' },
        },
      ],
      disclaimer: 'test order',
    },
    swapLegs: [
      {
        destinationAssetId: BTC,
        depositAddress: 'open-order.near',
        depositType: 'INTENTS',
        fundingTokenId: USDT,
        amountIn: '100000000',
        amountInFormatted: '100',
        minAmountOut: '90000000',
        amountOutFormatted: '1',
        status: 'SUCCESS',
        correlationId: 'open-order-cid',
        signature: 'open-order-sig',
      },
    ],
    openSettledAt: now,
    openIntentHash: 'open-order-intent',
    openTxHash: 'open-order-tx',
  }
}

function buildPendingProcessingOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  now?: Date
}): Order {
  const now = args.now ?? new Date('2026-02-20T00:00:00.000Z')

  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status: 'PROCESSING',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: BTC,
      kind: 'REBALANCE',
      spendAmount: '0.3',
      slippageBps: 50,
      legs: [
        {
          assetId: ETH,
          originAssetId: BTC,
          weightBps: 10_000,
          spendAmount: '0.3',
          token: { symbol: 'ETH' },
          originToken: { symbol: 'BTC' },
        },
      ],
      disclaimer: 'pending rebalance',
    },
    swapLegs: [
      {
        destinationAssetId: ETH,
        depositAddress: 'active-rebalance.near',
        depositType: 'INTENTS',
        fundingTokenId: BTC,
        amountIn: '30000000',
        amountInFormatted: '0.3',
        minAmountOut: '1400000000000000000',
        quotedOutAmountFormatted: '1.5',
        status: 'PROCESSING',
        correlationId: 'active-rebalance-cid',
        signature: 'active-rebalance-sig',
      },
    ],
  }
}

function buildPlan(investmentId: string): RebalancePlanResult {
  return {
    investmentId,
    bucketId: 'left-curve',
    assets: [
      {
        assetId: BTC,
        symbol: 'BTC',
        decimals: 8,
        amountBase: '70000000',
        amountFormatted: '0.7',
        markPriceUsd: 100,
        currentValueUsd: 70,
        currentWeightBps: 7000,
        targetWeightBps: 4000,
        targetValueUsd: 40,
        driftUsd: 30,
      },
      {
        assetId: ETH,
        symbol: 'ETH',
        decimals: 18,
        amountBase: '3000000000000000000',
        amountFormatted: '3',
        markPriceUsd: 10,
        currentValueUsd: 30,
        currentWeightBps: 3000,
        targetWeightBps: 6000,
        targetValueUsd: 60,
        driftUsd: -30,
      },
    ],
    proposedLegs: [
      {
        originAssetId: BTC,
        originSymbol: 'BTC',
        destinationAssetId: ETH,
        destinationSymbol: 'ETH',
        amountInBase: '30000000',
        amountInFormatted: '0.3',
        plannedValueUsd: 30,
        targetWeightBps: 6000,
        originDecimals: 8,
        destinationDecimals: 18,
      },
    ],
    skippedLegs: [],
    totalPortfolioValueUsd: 100,
    totalDriftUsd: 30,
    totalDriftAddressedUsd: 30,
    residualDriftUsd: 0,
  }
}

async function createOwnerInvestment(args: { ownerAddress: string }) {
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
    bucketId: 'left-curve',
  })

  return {
    intentsAccountId,
    investment,
  }
}

async function createRunningInvestment(args: { ownerAddress: string }) {
  const { markRunningFromOrder } = await import('@/server/store/investments')
  const { upsertMockOrder } = await import('@/server/store/orders')

  const { investment, intentsAccountId } = await createOwnerInvestment({
    ownerAddress: args.ownerAddress,
  })

  const openOrder = buildOpenSuccessOrder({
    id: randomUUID(),
    investmentId: investment.id,
    intentsAccountId,
  })

  await upsertMockOrder(openOrder)
  await markRunningFromOrder({
    investmentId: investment.id,
    order: openOrder,
  })

  return {
    intentsAccountId,
    investment,
    openOrder,
  }
}

describe('rebalance order lifecycle (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_rebalance_order_lifecycle',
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
    buildRebalancePlanMock.mockReset()
    oneClickQuoteMock.mockReset()
  })

  it('prepares and finalizes a REBALANCE order without changing lifecycle links', async () => {
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareRebalanceOrder } = await import('./orderLifecycle.rebalance')
    const { getAppDb } = await import('@/server/db/appDb')

    const { investment, intentsAccountId, openOrder } =
      await createRunningInvestment({
        ownerAddress: 'rebalance-owner.near',
      })

    buildRebalancePlanMock.mockResolvedValue(buildPlan(investment.id))
    oneClickQuoteMock.mockResolvedValue(
      buildQuoteResponse({
        depositAddress: 'rebalance-finalize.near',
      }),
    )

    const draft = await prepareRebalanceOrder(
      {
        investmentId: investment.id,
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    const appDb = getAppDb()
    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id', 'kind', 'payload_json'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirstOrThrow()
    const payload = (
      typeof draftRow.payload_json === 'string'
        ? JSON.parse(draftRow.payload_json)
        : draftRow.payload_json
    ) as {
      kind: string
      expectedInvestmentStatus: string
      requiredOpenOrderId?: string
      quotePreview: { kind: string }
    }

    expect(draftRow.kind).toBe('REBALANCE')
    expect(payload.kind).toBe('REBALANCE')
    expect(payload.expectedInvestmentStatus).toBe('RUNNING')
    expect(payload.requiredOpenOrderId).toBe(openOrder.id)
    expect(payload.quotePreview.kind).toBe('REBALANCE')

    const finalized = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
      },
      {
        intentsAccountId,
      },
    )

    expect(finalized.quote.kind).toBe('REBALANCE')
    expect(finalized.status).toBe('PENDING_DEPOSIT')

    const persistedOrder = await appDb
      .selectFrom('bucket_orders')
      .select(['id', 'kind', 'status', 'funding_token_id', 'investment_id'])
      .where('id', '=', finalized.id)
      .executeTakeFirstOrThrow()
    const persistedLegs = await appDb
      .selectFrom('bucket_order_legs')
      .select([
        'leg_index',
        'origin_asset_id',
        'quote_asset_id',
        'destination_asset_id',
      ])
      .where('order_id', '=', finalized.id)
      .orderBy('leg_index', 'asc')
      .execute()
    const persistedQuotes = await appDb
      .selectFrom('v2_order_leg_quotes as q')
      .innerJoin('bucket_order_legs as l', 'l.id', 'q.bucket_order_leg_id')
      .select(['q.id', 'q.is_dry_run'])
      .where('l.order_id', '=', finalized.id)
      .execute()
    const refreshedInvestment = await appDb
      .selectFrom('investments')
      .select(['status', 'open_order_id', 'close_order_id'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()
    const deletedDraft = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()

    expect(deletedDraft).toBeUndefined()
    expect(persistedOrder).toMatchObject({
      id: finalized.id,
      kind: 'REBALANCE',
      status: 'PENDING_DEPOSIT',
      funding_token_id: BTC,
      investment_id: investment.id,
    })
    expect(persistedLegs).toEqual([
      expect.objectContaining({
        leg_index: 0,
        origin_asset_id: BTC,
        quote_asset_id: ETH,
        destination_asset_id: ETH,
      }),
    ])
    expect(persistedQuotes).toHaveLength(1)
    expect(persistedQuotes[0]?.is_dry_run).toBe(false)
    expect(refreshedInvestment).toMatchObject({
      status: 'RUNNING',
      open_order_id: openOrder.id,
      close_order_id: null,
    })
  })

  it('reuses a matching prepared rebalance draft for preview and retry after reload', async () => {
    const { prepareRebalanceOrder, previewRebalanceOrder } =
      await import('./orderLifecycle.rebalance')

    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress: 'rebalance-resume-preview.near',
    })

    buildRebalancePlanMock.mockResolvedValue(buildPlan(investment.id))
    oneClickQuoteMock.mockResolvedValue(
      buildQuoteResponse({
        depositAddress: 'rebalance-resume-preview.near',
      }),
    )

    const draft = await prepareRebalanceOrder(
      {
        investmentId: investment.id,
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)

    oneClickQuoteMock.mockReset()
    oneClickQuoteMock.mockRejectedValue(
      new Error('preview should reuse the prepared draft quote'),
    )

    const preview = await previewRebalanceOrder(
      {
        investmentId: investment.id,
        slippageBps: 50,
      },
      {
        intentsAccountId,
      },
    )

    expect(preview.quotePreview).toEqual(draft.quotePreview)
    expect(preview.message).toBe(
      'Prepared rebalance found. Confirm rebalance to resume the existing prepared draft.',
    )
    expect(oneClickQuoteMock).not.toHaveBeenCalled()

    const resumedDraft = await prepareRebalanceOrder(
      {
        investmentId: investment.id,
        slippageBps: 50,
      },
      {
        intentsAccountId,
        userChainType: 'near',
      },
    )

    expect(resumedDraft.draftExecutionId).toBe(draft.draftExecutionId)
    expect(resumedDraft.quotePreview).toEqual(draft.quotePreview)
    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('rejects non-running investments', async () => {
    const { prepareRebalanceOrder } = await import('./orderLifecycle.rebalance')

    const { investment, intentsAccountId } = await createOwnerInvestment({
      ownerAddress: 'rebalance-open-investment.near',
    })

    await expect(
      prepareRebalanceOrder(
        {
          investmentId: investment.id,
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
        domain: 'INVESTMENT',
        reason: 'STATE_RUNNING_REQUIRED',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      expect(error.appError.user.message).toBe(
        'Only RUNNING investments can be rebalanced.',
      )
      return true
    })
  })

  it('rejects connected wallets that do not own the running investment', async () => {
    const { prepareRebalanceOrder } = await import('./orderLifecycle.rebalance')

    const { investment } = await createRunningInvestment({
      ownerAddress: 'rebalance-owned-investment.near',
    })
    const differentIntentsAccountId = authIdentity.authHandleToIntentsUserId(
      'different-rebalance-owner.near',
      'near',
    )

    await expect(
      prepareRebalanceOrder(
        {
          investmentId: investment.id,
          slippageBps: 50,
        },
        {
          intentsAccountId: differentIntentsAccountId,
          userChainType: 'near',
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'INVESTMENT',
        reason: 'OWNER_MISMATCH',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      expect(error.appError.user.message).toBe(
        'Connected wallet does not match the investment owner.',
      )
      return true
    })
  })

  it('rejects rebalance prepare when an active order already exists', async () => {
    const { prepareRebalanceOrder } = await import('./orderLifecycle.rebalance')
    const { upsertMockOrder } = await import('@/server/store/orders')

    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress: 'rebalance-active-order.near',
    })

    await upsertMockOrder(
      buildPendingProcessingOrder({
        id: randomUUID(),
        investmentId: investment.id,
        intentsAccountId,
      }),
    )

    await expect(
      prepareRebalanceOrder(
        {
          investmentId: investment.id,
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
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      expect(error.appError.user.message).toBe(
        'Investment has an order in progress.',
      )
      return true
    })
  })
})
