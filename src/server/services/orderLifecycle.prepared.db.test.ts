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
  now?: Date
  quoteLegs?: Order['quote']['legs']
  swapLegs?: Order['swapLegs']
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
        status: 'SUCCESS',
      },
    ],
    openSettledAt: now,
    openIntentHash: 'intent-hash',
    openTxHash: 'tx-hash',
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

  it('prepareInvest creates a draft, reserves pending_order_id, and does not insert bucket_orders', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { getInvestmentById } = await import('@/server/store/investments')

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

    const refreshed = await getInvestmentById(investment.id)

    expect(orders).toHaveLength(0)
    expect(draftRow).toEqual({
      id: draft.draftExecutionId,
      investment_id: investment.id,
      kind: 'INVEST',
    })
    expect(refreshed?.pendingOrderId).toBe(draft.draftExecutionId)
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
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'No liquidity is currently available for: BTC. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
    })
  })

  it('prepareExit creates a draft, reserves pending_order_id, and does not insert a new bucket_order', async () => {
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

    const reservedInvestment = await appDb
      .selectFrom('investments')
      .select(['pending_order_id'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(Number(afterCount.count)).toBe(Number(beforeCount.count))
    expect(draftRow?.kind).toBe('EXIT')
    expect(reservedInvestment.pending_order_id).toBe(draft.draftExecutionId)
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
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'A different close order is already in progress. Retry with the same close settings to resume it.',
    })
  })

  it('previewExit returns explicit skipped legs and does not reserve pending_order_id', async () => {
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
        weightBps: 5000,
      }),
    ])
    expect(preview.skippedLegCount).toBe(1)
    expect(preview.skippedLegs).toEqual([
      expect.objectContaining({
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: expect.any(String),
        amountBase: '5570',
        weightBps: 5000,
        reason: 'TOO_SMALL_OR_UNROUTABLE',
      }),
    ])

    const appDb = getAppDb()
    const reservedInvestment = await appDb
      .selectFrom('investments')
      .select(['pending_order_id'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()
    const draftCount = await appDb
      .selectFrom('order_execution_drafts')
      .select(({ fn }) => fn.count<string>('id').as('count'))
      .where('investment_id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(reservedInvestment.pending_order_id).toBeNull()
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
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Exit amount is too low to bridge on available routes. (minimum: 10000)',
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
    const { getInvestmentById } = await import('@/server/store/investments')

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
        publishIntentHashes: ['intent-1'],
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
          publishIntentHashes: ['intent-1'],
        },
        {
          intentsAccountId: differentIntentsAccountId,
        },
      ),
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
      finalizePreparedDraft(
        {
          draftExecutionId: draft.draftExecutionId,
          publishIntentHashes: ['intent-1'],
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Quote expired, please review again.',
    })

    const draftRow = await appDb
      .selectFrom('order_execution_drafts')
      .select(['id'])
      .where('id', '=', draft.draftExecutionId)
      .executeTakeFirst()
    const refreshedInvestment = await getInvestmentById(investment.id)
    expect(draftRow).toBeUndefined()
    expect(refreshedInvestment?.pendingOrderId).toBeUndefined()
  })

  it('rejects finalize if investment already has pending_order_id', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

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

    await getAppDb()
      .insertInto('order_execution_drafts')
      .values({
        id: '00000000-0000-0000-0000-000000000965',
        kind: 'INVEST',
        investment_id: investment.id,
        intents_account_id: intentsAccountId,
        payload_json: '{}',
        expires_at: '2099-01-01T00:00:00.000Z',
      })
      .execute()

    await getAppDb()
      .updateTable('investments')
      .set({
        pending_order_id: '00000000-0000-0000-0000-000000000965',
      })
      .where('id', '=', investment.id)
      .execute()

    await expect(
      finalizePreparedDraft(
        {
          draftExecutionId: draft.draftExecutionId,
          publishIntentHashes: ['intent-1'],
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Investment state changed or an order is already in progress. Please review again.',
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
    expect(refreshed?.pendingOrderId).toBeUndefined()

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
        publishIntentHashes: ['intent-1'],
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

  it('prepareExit heals stale pending_order_id before reserving a new draft', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { prepareExitOrder } = await import('./orderLifecycle.exit')

    const ownerAddress = 'prepare-exit-stale-pending.near'
    const { investment, intentsAccountId } = await createRunningInvestment({
      ownerAddress,
    })

    await getAppDb()
      .updateTable('investments')
      .set({
        pending_order_id: '00000000-0000-0000-0000-000000000944',
      })
      .where('id', '=', investment.id)
      .execute()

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

    const refreshed = await getAppDb()
      .selectFrom('investments')
      .select(['pending_order_id'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(draft.draftExecutionId).toBeTruthy()
    expect(refreshed.pending_order_id).toBe(draft.draftExecutionId)
  })

  it('finalizePreparedDraft heals stale conflicting pending_order_id', async () => {
    const { getAppDb } = await import('@/server/db/appDb')
    const { finalizePreparedDraft } = await import('./orderLifecycle.prepared')
    const { prepareInvestOrder } = await import('./orderLifecycle.invest')

    const ownerAddress = 'finalize-stale-pending.near'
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

    await getAppDb()
      .updateTable('investments')
      .set({
        pending_order_id: '00000000-0000-0000-0000-000000000947',
      })
      .where('id', '=', investment.id)
      .execute()

    const finalized = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
        publishIntentHashes: ['intent-1'],
      },
      {
        intentsAccountId,
      },
    )

    expect(finalized.id).toBe(draft.draftExecutionId)
    expect(finalized.status).toBe('PENDING_DEPOSIT')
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
        publishIntentHashes: ['intent-1'],
      },
      {
        intentsAccountId,
      },
    )

    const second = await finalizePreparedDraft(
      {
        draftExecutionId: draft.draftExecutionId,
        publishIntentHashes: ['intent-1'],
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
