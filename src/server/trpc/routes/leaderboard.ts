import { z } from 'zod'
import { sql } from 'kysely'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type {
  Bucket,
  FeedActorChainType,
  Investment,
  LeaderboardMode,
  LeaderboardRow,
} from '@/shared/domain/types'
import {
  LeaderboardModeSchema,
  LeaderboardRowSchema,
} from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import { daysWindowSince } from '@/server/services/feed'
import { getBucketSeries } from '@/server/services/marketData'
import {
  computePnlFromInvestedAndReturn,
  summarizeSeriesPerformance,
} from '@/server/services/pnl.shared'
import { listBuckets } from '@/server/store/buckets'
import { listInvestments } from '@/server/store/investments'
import { getMockOrder } from '@/server/store/orders'
import { formatPct, formatUsd, parseUsd } from '@/shared/format'

function statusFilterForMode(
  mode: LeaderboardMode,
): Array<Investment['status']> {
  switch (mode) {
    case 'ALL':
      return ['RUNNING', 'CLOSED']
    case 'REALISED':
      return ['CLOSED']
    case 'VALUE':
      return ['RUNNING', 'CLOSED']
  }
}

function parseNumberish(value: string): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function compareByCreatedAtDesc(a: LeaderboardRow, b: LeaderboardRow): number {
  return b.createdAt.getTime() - a.createdAt.getTime()
}

type LeaderboardActorIdentity = {
  chainType: FeedActorChainType
  address: string
}

function normalizeActorChainType(
  chainType: string | null | undefined,
): FeedActorChainType {
  if (
    chainType === 'evm' ||
    chainType === 'solana' ||
    chainType === 'near' ||
    chainType === 'webauthn'
  ) {
    return chainType
  }

  return 'unknown'
}

async function getLatestLeaderboardActorIdentityByUserId(
  userIds: Array<string>,
): Promise<Map<string, LeaderboardActorIdentity>> {
  if (!userIds.length) return new Map()

  const db = getAppDb()
  const rows = await db
    .selectFrom('users as u')
    .leftJoin(
      (eb) =>
        eb
          .selectFrom(
            eb
              .selectFrom('user_identities as ui')
              .select([
                'ui.user_id',
                'ui.chain_type',
                'ui.address',
                sql<number>`row_number() over (partition by ui.user_id order by coalesce(ui.last_used_at, ui.created_at) desc, ui.created_at desc)`.as(
                  'identity_rank',
                ),
              ])
              .as('ranked_identities'),
          )
          .select([
            'ranked_identities.user_id',
            'ranked_identities.chain_type',
            'ranked_identities.address',
          ])
          .where('ranked_identities.identity_rank', '=', 1)
          .as('identity'),
      (join) => join.onRef('identity.user_id', '=', 'u.id'),
    )
    .select([
      'u.id as user_id',
      'identity.chain_type as chain_type',
      'identity.address as address',
    ])
    .where('u.id', 'in', userIds)
    .execute()

  const identityByUserId = new Map<string, LeaderboardActorIdentity>()
  for (const row of rows) {
    identityByUserId.set(row.user_id, {
      chainType: normalizeActorChainType(row.chain_type),
      address: row.address ?? row.user_id,
    })
  }

  return identityByUserId
}

function sortRows(args: {
  mode: LeaderboardMode
  rows: Array<LeaderboardRow>
}): Array<LeaderboardRow> {
  const out = args.rows.slice()

  out.sort((a, b) => {
    if (args.mode === 'VALUE') {
      const investedDiff =
        parseNumberish(b.investedUsd) - parseNumberish(a.investedUsd)
      if (investedDiff !== 0) return investedDiff

      const pnlDiff = parseNumberish(b.pnlPct) - parseNumberish(a.pnlPct)
      if (pnlDiff !== 0) return pnlDiff

      const createdDiff = compareByCreatedAtDesc(a, b)
      if (createdDiff !== 0) return createdDiff

      return a.investmentId.localeCompare(b.investmentId)
    }

    const pnlDiff = parseNumberish(b.pnlPct) - parseNumberish(a.pnlPct)
    if (pnlDiff !== 0) return pnlDiff

    const investedDiff =
      parseNumberish(b.investedUsd) - parseNumberish(a.investedUsd)
    if (investedDiff !== 0) return investedDiff

    const createdDiff = compareByCreatedAtDesc(a, b)
    if (createdDiff !== 0) return createdDiff

    return a.investmentId.localeCompare(b.investmentId)
  })

  return out
}

function zeroedRow(args: {
  investment: Investment
  bucketName: string
  actorIdentityByUserId: Map<string, LeaderboardActorIdentity>
}): LeaderboardRow {
  const actorIdentity = args.actorIdentityByUserId.get(
    args.investment.intentsAccountId,
  )

  return {
    investmentId: args.investment.id,
    intentsAccountId: args.investment.intentsAccountId,
    actorChainType: actorIdentity?.chainType ?? 'unknown',
    actorAddress: actorIdentity?.address ?? args.investment.intentsAccountId,
    bucketId: args.investment.bucketId,
    bucketName: args.bucketName,
    status: args.investment.status,
    createdAt: args.investment.createdAt,
    openAt: args.investment.openAt,
    closeAt: args.investment.closeAt,
    investedUsd: '0',
    valueUsd: '0',
    pnlUsd: '0',
    pnlPct: '0',
  }
}

async function toLeaderboardRow(args: {
  investment: Investment
  bucketById: Map<string, Bucket>
  actorIdentityByUserId: Map<string, LeaderboardActorIdentity>
}): Promise<LeaderboardRow> {
  const { investment } = args
  const bucket = args.bucketById.get(investment.bucketId)
  const bucketName = bucket?.name ?? investment.bucketId
  const actorIdentity = args.actorIdentityByUserId.get(
    investment.intentsAccountId,
  )
  const actorChainType = actorIdentity?.chainType ?? 'unknown'
  const actorAddress = actorIdentity?.address ?? investment.intentsAccountId

  if (investment.status === 'OPEN' || !investment.openOrderId) {
    return zeroedRow({
      investment,
      bucketName,
      actorIdentityByUserId: args.actorIdentityByUserId,
    })
  }

  const openOrder = await getMockOrder(investment.openOrderId)
  if (!openOrder) {
    return zeroedRow({
      investment,
      bucketName,
      actorIdentityByUserId: args.actorIdentityByUserId,
    })
  }

  const snapshotBucket: Bucket = {
    id: investment.bucketId,
    name: bucketName,
    description: bucket?.description ?? 'User bucket',
    riskTag: bucket?.riskTag ?? 'custom',
    benchmarkIds: bucket?.benchmarkIds ?? ['bitcoin', 'sp500', 'gold'],
    components: openOrder.quote.legs.map((leg) => ({
      assetId: leg.assetId,
      weightBps: leg.weightBps,
    })),
  }

  const investedUsd = openOrder.quote.legs.reduce(
    (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
    0,
  )

  const openAt =
    investment.openAt ?? openOrder.openSettledAt ?? openOrder.createdAt
  const closeAt = investment.closeAt ?? null
  const days = daysWindowSince(openAt, closeAt?.getTime())

  let returnPct = 0
  try {
    const series = await getBucketSeries({ bucket: snapshotBucket, days })
    const performance = summarizeSeriesPerformance({
      series,
      startAt: openAt,
      endAt: closeAt ?? new Date(),
      interval: 'day',
    })
    returnPct = performance?.returnPct ?? 0
  } catch {
    returnPct = 0
  }

  const pnl = computePnlFromInvestedAndReturn({
    investedUsd,
    returnPct,
  })

  return {
    investmentId: investment.id,
    intentsAccountId: investment.intentsAccountId,
    actorChainType,
    actorAddress,
    bucketId: investment.bucketId,
    bucketName,
    status: investment.status,
    createdAt: investment.createdAt,
    openAt,
    closeAt: closeAt ?? undefined,
    investedUsd: formatUsd(pnl.investedUsd),
    valueUsd: formatUsd(pnl.valueUsd),
    pnlUsd: formatUsd(pnl.pnlUsd),
    pnlPct: formatPct(pnl.pnlPct),
  }
}

export const leaderboardRouter = {
  list: publicProcedure
    .input(
      z.object({
        mode: LeaderboardModeSchema.default('ALL'),
        limit: z.number().int().min(1).max(500).default(100),
      }),
    )
    .query(async ({ input }) => {
      const investments = await listInvestments({
        statuses: statusFilterForMode(input.mode),
      })

      if (investments.length === 0) return []

      const buckets = await listBuckets()
      const bucketById = new Map(buckets.map((bucket) => [bucket.id, bucket]))
      const uniqueUserIds = Array.from(
        new Set(investments.map((investment) => investment.intentsAccountId)),
      )
      const actorIdentityByUserId =
        await getLatestLeaderboardActorIdentityByUserId(uniqueUserIds)

      const rows = await Promise.all(
        investments.map((investment) =>
          toLeaderboardRow({
            investment,
            bucketById,
            actorIdentityByUserId,
          }),
        ),
      )

      const sorted = sortRows({ mode: input.mode, rows })
      return LeaderboardRowSchema.array().parse(sorted.slice(0, input.limit))
    }),
} satisfies TRPCRouterRecord
