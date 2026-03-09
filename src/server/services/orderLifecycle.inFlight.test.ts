// @vitest-environment node
import { authIdentity } from '@defuse-protocol/internal-utils'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'
import { isAppError } from '@/server/lib/errors/appError'

function buildInvestSuccessOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  status?: Order['status']
  now?: Date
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

  it('rejects prepareInvestOrder when the investment already has an active order', async () => {
    const ownerAddress = 'owner-inflight-confirm.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )

    const { prepareInvestOrder } = await import('./orderLifecycle.invest')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { upsertUser } = await import('@/server/store/users')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await upsertMockOrder(
      buildInvestSuccessOrder({
        id: '00000000-0000-0000-0000-000000000941',
        investmentId: investment.id,
        intentsAccountId,
        status: 'PROCESSING',
      }),
    )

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
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      return true
    })
  })

  it('rejects prepareExitOrder when the investment already has an active order', async () => {
    const ownerAddress = 'owner-inflight-exit.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )

    const { prepareExitOrder } = await import('./orderLifecycle.exit')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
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

    await upsertMockOrder({
      ...buildInvestSuccessOrder({
        id: '00000000-0000-0000-0000-000000000951',
        investmentId: investment.id,
        intentsAccountId,
        status: 'PROCESSING',
      }),
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:btc.omft.near',
        kind: 'EXIT',
        spendAmount: 'ALL',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: 'ALL',
          },
        ],
        disclaimer: 'test order',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:usdt.tether-token.near',
          depositAddress: 'intents.demo.near',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'PROCESSING',
        },
      ],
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
})
