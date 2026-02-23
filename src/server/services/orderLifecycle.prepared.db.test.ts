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
    {
      assetId: 'nep141:btc.omft.near',
      decimals: 8,
      blockchain: 'near',
      symbol: 'BTC',
      price: 100_000,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

function mockQuoteSuccess() {
  oneClickQuoteMock.mockResolvedValue({
    correlationId: 'cid-prepared-order',
    timestamp: '2026-01-01T00:00:00.000Z',
    signature: 'sig-prepared-order',
    quote: {
      depositAddress: 'deposit.intents.near',
      depositMemo: 'memo',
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
          estimatedOutAmountFormatted: '0.000001',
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

async function createRunningInvestment(args: { ownerAddress: string }) {
  const { markRunningFromOrder } = await import('@/server/store/investments')
  const { upsertMockOrder } = await import('@/server/store/orders')

  const { investment, intentsAccountId } = await createOwnerInvestment({
    ownerAddress: args.ownerAddress,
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

  return {
    intentsAccountId,
    investment,
    openOrder,
  }
}

describe('prepared order lifecycle', () => {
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
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  beforeEach(() => {
    oneClickQuoteMock.mockReset()
    mockQuoteSuccess()
  })

  it('prepareInvest creates a draft, reserves pending_order_id, and does not insert bucket_orders', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { getInvestmentById } = await import('@/server/store/investments')

    const ownerAddress = 'prepare-invest-owner.near'
    const { investment } = await createOwnerInvestment({ ownerAddress })

    const draft = await prepareInvestOrder({
      investmentId: investment.id,
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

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

    const refreshed = await getInvestmentById(investment.id)

    expect(orders).toHaveLength(0)
    expect(draftRow).toEqual({
      id: draft.draftExecutionId,
      investment_id: investment.id,
      kind: 'INVEST',
    })
    expect(refreshed?.pendingOrderId).toBe(draft.draftExecutionId)
  })

  it('prepareExit creates a draft, reserves pending_order_id, and does not insert a new bucket_order', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-owner.near'
    const { investment } = await createRunningInvestment({ ownerAddress })

    const appDb = getAppDb()
    const beforeCount = await appDb
      .selectFrom('bucket_orders')
      .select(({ fn }) => fn.count<string>('id').as('count'))
      .where('investment_id', '=', investment.id)
      .executeTakeFirstOrThrow()

    const draft = await prepareExitOrder({
      investmentId: investment.id,
      exitToTokenId: 'nep141:usdt.tether-token.near',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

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

    const reservedInvestment = await appDb
      .selectFrom('investments')
      .select(['pending_order_id'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(Number(afterCount.count)).toBe(Number(beforeCount.count))
    expect(draftRow?.kind).toBe('EXIT')
    expect(reservedInvestment.pending_order_id).toBe(draft.draftExecutionId)
  })

  it('finalizePreparedDraft creates order + pending link atomically', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { getInvestmentById } = await import('@/server/store/investments')

    const ownerAddress = 'finalize-owner.near'
    const { investment } = await createOwnerInvestment({ ownerAddress })

    const draft = await prepareInvestOrder({
      investmentId: investment.id,
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    const finalized = await finalizePreparedDraft({
      draftExecutionId: draft.draftExecutionId,
      userAddress: ownerAddress,
      userChainType: 'near',
      publishIntentHashes: ['intent-1'],
    })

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

    const refreshed = await getInvestmentById(investment.id)

    expect(finalized.id).toBe(draft.draftExecutionId)
    expect(finalized.status).toBe('PENDING_DEPOSIT')
    expect(refreshed?.pendingOrderId).toBe(finalized.id)
    expect(quotes.length).toBeGreaterThan(0)
  })

  it('rejects finalize for wrong owner and expired drafts', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-owner-check.near'
    const { investment } = await createOwnerInvestment({ ownerAddress })

    const draft = await prepareInvestOrder({
      investmentId: investment.id,
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    await expect(
      finalizePreparedDraft({
        draftExecutionId: draft.draftExecutionId,
        userAddress: 'different-owner.near',
        userChainType: 'near',
        publishIntentHashes: ['intent-1'],
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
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
      finalizePreparedDraft({
        draftExecutionId: draft.draftExecutionId,
        userAddress: ownerAddress,
        userChainType: 'near',
        publishIntentHashes: ['intent-1'],
      }),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Quote expired, please review again.',
    })

    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()
    expect(draftRow).toBeUndefined()
  })

  it('rejects finalize if investment already has pending_order_id', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-pending-conflict.near'
    const { investment } = await createOwnerInvestment({ ownerAddress })

    const draft = await prepareInvestOrder({
      investmentId: investment.id,
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    await getAppDb()
      .updateTable('investments')
      .set({
        pending_order_id: '00000000-0000-0000-0000-000000000965',
      })
      .where('id', '=', investment.id)
      .execute()

    await expect(
      finalizePreparedDraft({
        draftExecutionId: draft.draftExecutionId,
        userAddress: ownerAddress,
        userChainType: 'near',
        publishIntentHashes: ['intent-1'],
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Investment state changed or an order is already in progress. Please review again.',
    })
  })

  it('is idempotent for repeated finalize calls', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-idempotent-owner.near'
    const { investment } = await createOwnerInvestment({ ownerAddress })

    const draft = await prepareInvestOrder({
      investmentId: investment.id,
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      userAddress: ownerAddress,
      userChainType: 'near',
    })

    const first = await finalizePreparedDraft({
      draftExecutionId: draft.draftExecutionId,
      userAddress: ownerAddress,
      userChainType: 'near',
      publishIntentHashes: ['intent-1'],
    })

    const second = await finalizePreparedDraft({
      draftExecutionId: draft.draftExecutionId,
      userAddress: ownerAddress,
      userChainType: 'near',
      publishIntentHashes: ['intent-1'],
    })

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
