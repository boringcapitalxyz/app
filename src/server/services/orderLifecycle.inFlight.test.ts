// @vitest-environment node
import { authIdentity } from '@defuse-protocol/internal-utils'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'

function buildInvestSuccessOrder(args: {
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
        minAmountOut: '1',
        amountOutFormatted: '1',
        status: 'SUCCESS',
      },
    ],
    openSettledAt: now,
    openIntentHash: 'intent-hash',
    openTxHash: 'tx-hash',
  }
}

describe('order lifecycle in-flight guards', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_order_lifecycle_in_flight',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  }, 60_000)

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 60_000)

  it('rejects prepareInvestOrder when the investment already has a pending order', async () => {
    const ownerAddress = 'owner-inflight-confirm.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )

    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { createInvestmentForBucket, setPendingOrder } =
      await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await getAppDb()
      .insertInto('order_execution_drafts')
      .values({
        id: '00000000-0000-0000-0000-000000000941',
        kind: 'INVEST',
        investment_id: investment.id,
        intents_account_id: intentsAccountId,
        payload_json: '{}',
        expires_at: '2099-01-01T00:00:00.000Z',
      })
      .execute()

    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: '00000000-0000-0000-0000-000000000941',
      expectedStatus: 'OPEN',
    })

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
      message: 'Investment has an order in progress.',
    })
  })

  it('rejects prepareExitOrder when the investment already has a pending order', async () => {
    const ownerAddress = 'owner-inflight-exit.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )

    const { prepareExitOrder } = await import('./orderLifecycle.exit')
    const { createInvestmentForBucket, markRunningFromOrder, setPendingOrder } =
      await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await markRunningFromOrder({
      investmentId: investment.id,
      order: buildInvestSuccessOrder({
        id: '00000000-0000-0000-0000-000000000952',
        investmentId: investment.id,
        intentsAccountId,
      }),
    })

    await getAppDb()
      .insertInto('order_execution_drafts')
      .values({
        id: '00000000-0000-0000-0000-000000000951',
        kind: 'EXIT',
        investment_id: investment.id,
        intents_account_id: intentsAccountId,
        payload_json: '{}',
        expires_at: '2099-01-01T00:00:00.000Z',
      })
      .execute()

    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: '00000000-0000-0000-0000-000000000951',
      expectedStatus: 'RUNNING',
    })

    await expect(
      prepareExitOrder(
        {
          investmentId: investment.id,
          exitToTokenId: 'nep141:usdt.tether-token.near',
          slippageBps: 50,
        },
        {
          intentsAccountId,
          userChainType: 'near',
        },
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress.',
    })
  })
})
