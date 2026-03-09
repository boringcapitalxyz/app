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

function buildOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  kind: 'INVEST' | 'EXIT'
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
      kind: args.kind,
      spendAmount: args.kind === 'EXIT' ? 'ALL' : '1',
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

describe('closeOpenInvestment', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_close_open_investment',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl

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

  it('closes OPEN investment for the owner wallet', async () => {
    const ownerAddress = 'owner.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    const { upsertUser } = await import('@/server/store/users')
    const { closeOpenInvestment } = await import('./orderLifecycle.closeOpen')
    const { createInvestmentForBucket, getInvestmentById } =
      await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await expect(
      closeOpenInvestment(
        {
          investmentId: investment.id,
        },
        {
          intentsAccountId,
        },
      ),
    ).resolves.toEqual({ investmentId: investment.id })

    await expect(getInvestmentById(investment.id)).resolves.toMatchObject({
      id: investment.id,
      status: 'CLOSED',
      openOrderId: undefined,
      closeOrderId: undefined,
      closeAt: expect.any(Date),
    })
  })

  it('rejects non-owner wallet', async () => {
    const ownerAddress = 'owner-mismatch.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    const { upsertUser } = await import('@/server/store/users')
    const { closeOpenInvestment } = await import('./orderLifecycle.closeOpen')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const notOwnerIntentsAccountId = authIdentity.authHandleToIntentsUserId(
      'not-owner.near',
      'near',
    )

    await expect(
      closeOpenInvestment(
        {
          investmentId: investment.id,
        },
        {
          intentsAccountId: notOwnerIntentsAccountId,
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
      return true
    })
  })

  it('rejects OPEN investment with an active order', async () => {
    const ownerAddress = 'owner-pending.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    const { upsertUser } = await import('@/server/store/users')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { closeOpenInvestment } = await import('./orderLifecycle.closeOpen')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })
    await upsertMockOrder(
      buildOrder({
        id: '00000000-0000-0000-0000-000000000901',
        investmentId: investment.id,
        intentsAccountId,
        kind: 'INVEST',
        status: 'PROCESSING',
      }),
    )

    await expect(
      closeOpenInvestment(
        {
          investmentId: investment.id,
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

  it('rejects RUNNING investment', async () => {
    const ownerAddress = 'owner-running.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    const { upsertUser } = await import('@/server/store/users')
    const { closeOpenInvestment } = await import('./orderLifecycle.closeOpen')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })
    await markRunningFromOrder({
      investmentId: investment.id,
      order: buildOrder({
        id: '00000000-0000-0000-0000-000000000911',
        investmentId: investment.id,
        intentsAccountId,
        kind: 'INVEST',
      }),
    })

    await expect(
      closeOpenInvestment(
        {
          investmentId: investment.id,
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'INVESTMENT',
        reason: 'STATE_OPEN_REQUIRED',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      return true
    })
  })

  it('rejects CLOSED investment', async () => {
    const ownerAddress = 'owner-closed.near'
    const intentsAccountId = authIdentity.authHandleToIntentsUserId(
      ownerAddress,
      'near',
    )
    const { upsertUser } = await import('@/server/store/users')
    const { closeOpenInvestment } = await import('./orderLifecycle.closeOpen')
    const {
      createInvestmentForBucket,
      markClosedFromOrder,
      markRunningFromOrder,
    } = await import('@/server/store/investments')

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await markRunningFromOrder({
      investmentId: investment.id,
      order: buildOrder({
        id: '00000000-0000-0000-0000-000000000921',
        investmentId: investment.id,
        intentsAccountId,
        kind: 'INVEST',
      }),
    })
    await markClosedFromOrder({
      investmentId: investment.id,
      order: buildOrder({
        id: '00000000-0000-0000-0000-000000000922',
        investmentId: investment.id,
        intentsAccountId,
        kind: 'EXIT',
        now: new Date('2026-02-02T00:00:00.000Z'),
      }),
    })

    await expect(
      closeOpenInvestment(
        {
          investmentId: investment.id,
        },
        {
          intentsAccountId,
        },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'INVESTMENT',
        reason: 'STATE_OPEN_REQUIRED',
      })
      expect(error.appError.debug.entityId).toBe(investment.id)
      return true
    })
  })
})
