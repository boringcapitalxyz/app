// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'

function buildSuccessOrder(args: {
  orderId: string
  investmentId: string
  intentsAccountId: string
  now: Date
}): Order {
  return {
    id: args.orderId,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.now,
    updatedAt: args.now,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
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
          estimatedOutAmount: '100000',
        },
      ],
      disclaimer: 'test',
    },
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
        updatedAt: args.now,
        correlationId: 'cid_test',
        signature: 'sig_test',
        swapDetails: {
          amountIn: '100000000',
          amountOut: '100000',
          intentHashes: [`intent_${args.orderId}`],
          nearTxHashes: [`near_tx_${args.orderId}`],
        },
      },
    ],
    openSettledAt: args.now,
    openIntentHash: `intent_${args.orderId}`,
    openTxHash: `near_tx_${args.orderId}`,
  }
}

describe('portfolioLedgerCatchupWorker (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_ledger_catchup',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = ''
    process.env.ONECLICK_API_KEY = ''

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

  it('backfills SUCCESS orders and advances v2_ledger_sync_state', async () => {
    const now = new Date('2026-02-27T00:00:00.000Z')
    const intentsAccountId = 'catchup-good.near'
    const orderId = randomUUID()

    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { getAppDb } = await import('@/server/db/appDb')
    const { syncPortfolioLedgerCatchupBatch } =
      await import('@/server/services/portfolioLedgerCatchupWorker')

    await upsertUser({ id: intentsAccountId, now })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now,
    })
    await upsertMockOrder(
      buildSuccessOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId,
        now,
      }),
    )

    const result = await syncPortfolioLedgerCatchupBatch({
      accountBatchLimit: 10,
      maxRowsPerAccount: 1_000,
      concurrency: 4,
    })

    expect(result.accountsScanned).toBe(1)
    expect(result.succeeded).toBe(1)
    expect(result.failed).toBe(0)
    expect(result.fetched).toBe(1)
    expect(result.inserted).toBe(1)
    expect(result.nextAccountId).toBe(intentsAccountId)

    const appDb = getAppDb()
    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['source_ref'])
      .where('user_id', '=', intentsAccountId)
      .execute()
    expect(ledgerRows).toHaveLength(1)

    const syncStateRow = await appDb
      .selectFrom('v2_ledger_sync_state')
      .select(['user_id', 'last_order_id'])
      .where('user_id', '=', intentsAccountId)
      .executeTakeFirstOrThrow()
    expect(syncStateRow.user_id).toBe(intentsAccountId)
    expect(syncStateRow.last_order_id).toBe(orderId)
  })

  it('isolates per-account failures and continues processing other accounts', async () => {
    const now = new Date('2026-02-27T01:00:00.000Z')
    const goodAccountId = 'zz-catchup-good-2.near'
    const badAccountId = 'zz-catchup-bad-2.near'
    const goodOrderId = randomUUID()
    const badOrderId = randomUUID()

    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { getAppDb } = await import('@/server/db/appDb')
    const { syncPortfolioLedgerCatchupBatch } =
      await import('@/server/services/portfolioLedgerCatchupWorker')

    await upsertUser({ id: goodAccountId, now })
    await upsertUser({ id: badAccountId, now })

    const goodInvestment = await createInvestmentForBucket({
      intentsAccountId: goodAccountId,
      bucketId: 'left-curve',
      now,
    })
    const badInvestment = await createInvestmentForBucket({
      intentsAccountId: badAccountId,
      bucketId: 'left-curve',
      now,
    })

    await upsertMockOrder(
      buildSuccessOrder({
        orderId: goodOrderId,
        investmentId: goodInvestment.id,
        intentsAccountId: goodAccountId,
        now,
      }),
    )

    const appDb = getAppDb()
    await appDb
      .insertInto('bucket_orders')
      .values({
        id: badOrderId,
        investment_id: badInvestment.id,
        bucket_id: 'left-curve',
        bucket_version: badInvestment.bucketVersion,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        status: 'SUCCESS',
        intents_account_id: badAccountId,
        kind: 'INVEST',
        funding_token_id: 'nep141:usdt.tether-token.near',
        spend_amount: '1',
        slippage_bps: 50,
        deposit_type: 'INTENTS',
        disclaimer: 'bad order without legs',
        deposit_tx_hash: null,
        deposit_submitted_at: null,
        open_settled_at: null,
        open_intent_hash: null,
        open_tx_hash: null,
        open_block_height: null,
        open_block_timestamp: null,
      })
      .execute()

    const onAccountError = vi.fn()
    const result = await syncPortfolioLedgerCatchupBatch({
      afterAccountId: 'z',
      accountBatchLimit: 10,
      maxRowsPerAccount: 1_000,
      concurrency: 4,
      onAccountError,
    })

    expect(result.accountsScanned).toBe(2)
    expect(result.succeeded).toBe(1)
    expect(result.failed).toBe(1)
    expect(result.inserted).toBe(1)
    expect(onAccountError).toHaveBeenCalledTimes(1)
    expect(onAccountError.mock.calls[0]?.[0]).toMatchObject({
      intentsAccountId: badAccountId,
    })

    const goodLedgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id'])
      .where('order_id', '=', goodOrderId)
      .execute()
    expect(goodLedgerRows).toHaveLength(1)
  })

  it('prevents a second catch-up worker lock from being acquired', async () => {
    const lockKey = 7_700_199
    const { acquireOrderLedgerCatchupWorkerLock } =
      await import('@/server/services/portfolioLedgerCatchupWorker')

    const first = await acquireOrderLedgerCatchupWorkerLock({ lockKey })
    expect(first).not.toBeNull()

    const second = await acquireOrderLedgerCatchupWorkerLock({ lockKey })
    expect(second).toBeNull()

    await first?.release()

    const third = await acquireOrderLedgerCatchupWorkerLock({ lockKey })
    expect(third).not.toBeNull()
    await third?.release()
  })
})
