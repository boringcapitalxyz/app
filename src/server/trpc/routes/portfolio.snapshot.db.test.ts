import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { portfolioRouter } from './portfolio'

import type { Order } from '@/shared/domain/types'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickTokensMock, getMarkPriceSnapshotByAssetIdMock } = vi.hoisted(
  () => ({
    oneClickTokensMock: vi.fn(),
    getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  }),
)

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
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

describe('portfolioRouter.getSnapshot (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_portfolio_trpc',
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
        price: 50_000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-01-01T00:00:00.000Z'),
      pricesByAssetId: {
        'nep141:usdt.tether-token.near': {
          assetId: 'nep141:usdt.tether-token.near',
          priceUsd: 1,
          source: 'db',
        },
        'nep141:btc.omft.near': {
          assetId: 'nep141:btc.omft.near',
          priceUsd: 50_000,
          source: 'db',
        },
      },
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('returns holdings + pnl derived from ledger entries', async () => {
    const intentsAccountId = 'user.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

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

    await appDb
      .insertInto('v2_token_price_points')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
          interval: '1h',
          t: '2026-01-01T00:00:00.000Z',
          price_usd: '1.0',
          source: 'manual',
          fetched_at: '2026-01-01T00:00:00.000Z',
        },
        {
          token_id: 'nep141:btc.omft.near',
          interval: '1h',
          t: '2026-01-01T00:00:00.000Z',
          price_usd: '50000.0',
          source: 'manual',
          fetched_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .execute()

    await appDb
      .insertInto('v2_ledger_transactions')
      .values({
        id: '00000000-0000-0000-0000-000000000601',
        user_id: intentsAccountId,
        occurred_at: '2026-01-01T00:00:00.000Z',
        source: 'order',
        source_ref: 'order:test:leg:0',
        order_id: null,
        intent_hash: 'intent_1',
        tx_hash: 'tx1',
        block_height: null,
        block_timestamp: null,
        is_provisional: false,
        metadata: { test: true },
        created_at: '2026-01-01T00:00:00.000Z',
      })
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000000611',
          ledger_transaction_id: '00000000-0000-0000-0000-000000000601',
          token_id: 'nep141:usdt.tether-token.near',
          delta_base: '-100000000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000000612',
          ledger_transaction_id: '00000000-0000-0000-0000-000000000601',
          token_id: 'nep141:btc.omft.near',
          delta_base: '100000', // 0.001 BTC
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .execute()

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const snapshot = await caller.portfolio.getSnapshot({ intentsAccountId })

    expect(snapshot.holdings.length).toBeGreaterThan(0)
    expect(snapshot.pnl).toMatchObject({
      costBasisUsd: '100.00',
      valueUsd: '50.00',
      pnlUsd: '-50.00',
    })
  })

  it('keeps getSnapshot read-only and does not materialize orders into ledger rows', async () => {
    const intentsAccountId = 'user-orders.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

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
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    await appDb
      .insertInto('v2_token_price_points')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
          interval: '1h',
          t: '2026-01-02T00:00:00.000Z',
          price_usd: '1.0',
          source: 'manual',
          fetched_at: '2026-01-02T00:00:00.000Z',
        },
        {
          token_id: 'nep141:btc.omft.near',
          interval: '1h',
          t: '2026-01-02T00:00:00.000Z',
          price_usd: '50000.0',
          source: 'manual',
          fetched_at: '2026-01-02T00:00:00.000Z',
        },
      ])
      .onConflict((oc) =>
        oc.columns(['token_id', 'interval', 't', 'source']).doNothing(),
      )
      .execute()

    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const order: Order = {
      id: '00000000-0000-0000-0000-000000000701',
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:10.000Z'),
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
          updatedAt: new Date('2026-01-02T00:00:10.000Z'),
          correlationId: 'cid_success',
          signature: 'sig_success',
          swapDetails: {
            amountIn: '100000000',
            amountOut: '100000',
            intentHashes: ['intent_success'],
            nearTxHashes: ['near_tx_success'],
          },
        },
      ],
      openSettledAt: new Date('2026-01-02T00:00:10.000Z'),
      openIntentHash: 'intent_success',
      openTxHash: 'near_tx_success',
    }

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(order)

    const beforeLedgerCount = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('user_id', '=', intentsAccountId)
      .executeTakeFirstOrThrow()

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const snapshot = await caller.portfolio.getSnapshot({ intentsAccountId })
    expect(snapshot.holdings).toHaveLength(0)

    const afterLedgerCount = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('user_id', '=', intentsAccountId)
      .executeTakeFirstOrThrow()

    expect(Number(beforeLedgerCount.count)).toBe(0)
    expect(Number(afterLedgerCount.count)).toBe(0)
  })

  it('exports CSV history of ledger entries', async () => {
    const intentsAccountId = 'user.near'

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.exportHistoryCsv({
      intentsAccountId,
      limit: 10,
    })

    expect(res.filename).toMatch(/bucket_history_/)
    expect(res.csv).toContain(
      'occurred_at,source,source_ref,transaction_id,order_id',
    )
    expect(res.csv).toContain('order:test:leg:0')
    expect(res.csv).toContain('nep141:btc.omft.near')
  })
})
