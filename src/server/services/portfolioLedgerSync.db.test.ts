import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'

describe('portfolioLedgerSync (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_ledger' })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = ''
    process.env.ONECLICK_API_KEY = ''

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

  it('syncs successful app orders into v2 ledger tables', async () => {
    const intentsAccountId = 'user.near'

    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const { getAppDb } = await import('@/server/db/appDb')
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
      ])
      .execute()

    const orderId = '00000000-0000-0000-0000-000000000501'
    const order: Order = {
      id: orderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:10.000Z'),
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
          updatedAt: new Date('2026-01-01T00:00:10.000Z'),
          correlationId: 'cid_1',
          signature: 'sig_1',
          swapDetails: {
            amountIn: '100000000',
            amountOut: '100000',
            intentHashes: ['intent_1'],
            nearTxHashes: ['near_tx_1'],
          },
        },
      ],
      openSettledAt: new Date('2026-01-01T00:00:10.000Z'),
      openIntentHash: 'intent_1',
      openTxHash: 'near_tx_1',
    }

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(order)

    const { syncPortfolioLedger } =
      await import('@/server/services/portfolioLedgerSync')

    const first = await syncPortfolioLedger({
      intentsAccountId,
      maxRows: 10,
    })

    expect(first.fetched).toBe(1)
    expect(first.inserted).toBe(1)

    const transactions = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id', 'source', 'source_ref', 'intent_hash'])
      .where('user_id', '=', intentsAccountId)
      .execute()

    expect(transactions).toHaveLength(1)
    expect(transactions[0]).toMatchObject({
      source: 'order',
      source_ref: `order:${orderId}:leg:0`,
      intent_hash: 'intent_1',
    })

    const entries = await appDb
      .selectFrom('v2_ledger_entries')
      .select(['token_id', 'delta_base'])
      .where('ledger_transaction_id', '=', transactions[0].id)
      .orderBy('token_id', 'asc')
      .execute()

    expect(entries).toEqual([
      { token_id: 'nep141:btc.omft.near', delta_base: '100000' },
      { token_id: 'nep141:usdt.tether-token.near', delta_base: '-100000000' },
    ])

    const second = await syncPortfolioLedger({
      intentsAccountId,
      maxRows: 10,
    })

    expect(second.fetched).toBe(1)

    const transactionCount = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('user_id', '=', intentsAccountId)
      .executeTakeFirstOrThrow()

    const entryCount = await appDb
      .selectFrom('v2_ledger_entries')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow()

    expect(Number(transactionCount.count)).toBe(1)
    expect(Number(entryCount.count)).toBe(2)
  })

  it('keeps stablecoin symbol/decimals when fallback token rows are inserted', async () => {
    const intentsAccountId = 'fallback-user.near'

    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    const fallbackUsdtId = 'nep141:usdt-fallback-token.near'
    const fallbackBtcId = 'nep141:btc-fallback-token.near'
    const orderId = '00000000-0000-0000-0000-000000000601'

    const order: Order = {
      id: orderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:10.000Z'),
      status: 'SUCCESS',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: fallbackUsdtId,
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: fallbackBtcId,
            weightBps: 10_000,
            spendAmount: '100',
            estimatedOutAmount: '100000',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: fallbackBtcId,
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: fallbackUsdtId,
          amountIn: '100000000',
          amountInFormatted: '100',
          minAmountOut: '90000',
          amountOutFormatted: '0.001',
          status: 'SUCCESS',
          updatedAt: new Date('2026-01-02T00:00:10.000Z'),
          correlationId: 'cid_fallback_1',
          signature: 'sig_fallback_1',
          swapDetails: {
            amountIn: '100000000',
            amountOut: '100000',
            intentHashes: ['intent_fallback_1'],
            nearTxHashes: ['near_tx_fallback_1'],
          },
        },
      ],
      openSettledAt: new Date('2026-01-02T00:00:10.000Z'),
      openIntentHash: 'intent_fallback_1',
      openTxHash: 'near_tx_fallback_1',
    }

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(order)

    const { syncPortfolioLedger } =
      await import('@/server/services/portfolioLedgerSync')

    const result = await syncPortfolioLedger({
      intentsAccountId,
      maxRows: 10,
    })

    expect(result.fetched).toBe(1)
    expect(result.inserted).toBe(1)

    const rows = await appDb
      .selectFrom('v2_tokens')
      .select(['token_id', 'symbol', 'name', 'decimals'])
      .where('token_id', 'in', [fallbackUsdtId, fallbackBtcId])
      .execute()

    const byId = new Map(rows.map((row) => [row.token_id, row]))
    expect(byId.get(fallbackUsdtId)).toMatchObject({
      symbol: 'USDT',
      name: 'USDT',
      decimals: 6,
    })
    expect(byId.get(fallbackBtcId)).toMatchObject({
      symbol: fallbackBtcId,
      name: fallbackBtcId,
      decimals: 0,
    })
  })
})
