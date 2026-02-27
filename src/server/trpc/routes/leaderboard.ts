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
import { computeInvestmentAccounting } from '@/server/services/investmentAccounting'
import { getBucketSeries } from '@/server/services/marketData'
import { listBuckets } from '@/server/store/buckets'
import { listInvestments } from '@/server/store/investments'
import { formatPct, formatUsd } from '@/shared/format'
import { summarizeSeriesPerformance } from '@/shared/pnl/seriesPerformance'

const HIDDEN_DRAFT_FIELD_VALUE = 'N/A'

function statusFilterForMode(
  mode: LeaderboardMode,
): Array<Investment['status']> {
  switch (mode) {
    case 'ALL':
      return ['OPEN', 'RUNNING', 'CLOSED']
    case 'REALISED':
      return ['CLOSED']
    case 'VALUE':
      return ['RUNNING', 'CLOSED']
    case 'PAPER':
      return ['OPEN', 'CLOSED']
  }
}

function isDraftInvestment(
  investment: Pick<Investment, 'status' | 'openOrderId'>,
): boolean {
  return (
    investment.status === 'OPEN' ||
    (investment.status === 'CLOSED' && !investment.openOrderId)
  )
}

function shouldIncludeInvestmentInMode(
  mode: LeaderboardMode,
  investment: Pick<Investment, 'status' | 'openOrderId'>,
): boolean {
  if (mode === 'ALL') return true
  if (mode === 'PAPER') return isDraftInvestment(investment)
  return !isDraftInvestment(investment)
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

function toLeaderboardRow(args: {
  investment: Investment
  bucketById: Map<string, Bucket>
  actorIdentityByUserId: Map<string, LeaderboardActorIdentity>
  draftSyntheticPnlPctByInvestmentId: Map<string, number>
  accountingByInvestmentId: Map<
    string,
    {
      investedUsd: number
      currentValueUsd: number
      pnlUsd: number
      pnlPct: number
    }
  >
}): LeaderboardRow {
  const { investment } = args
  const bucket = args.bucketById.get(investment.bucketId)
  const bucketName = bucket?.name ?? investment.bucketId
  const actorIdentity = args.actorIdentityByUserId.get(
    investment.intentsAccountId,
  )
  const actorChainType = actorIdentity?.chainType ?? 'unknown'
  const actorAddress = actorIdentity?.address ?? investment.intentsAccountId
  const draftSyntheticPnlPct = args.draftSyntheticPnlPctByInvestmentId.get(
    investment.id,
  )
  if (typeof draftSyntheticPnlPct === 'number') {
    return {
      investmentId: investment.id,
      intentsAccountId: investment.intentsAccountId,
      actorChainType,
      actorAddress,
      bucketId: investment.bucketId,
      bucketName,
      status: investment.status,
      createdAt: investment.createdAt,
      openAt: investment.openAt,
      closeAt: investment.closeAt,
      investedUsd: HIDDEN_DRAFT_FIELD_VALUE,
      valueUsd: HIDDEN_DRAFT_FIELD_VALUE,
      pnlUsd: HIDDEN_DRAFT_FIELD_VALUE,
      pnlPct: formatPct(draftSyntheticPnlPct),
    }
  }

  const accounting = args.accountingByInvestmentId.get(investment.id)
  if (!accounting) {
    return zeroedRow({
      investment,
      bucketName,
      actorIdentityByUserId: args.actorIdentityByUserId,
    })
  }

  return {
    investmentId: investment.id,
    intentsAccountId: investment.intentsAccountId,
    actorChainType,
    actorAddress,
    bucketId: investment.bucketId,
    bucketName,
    status: investment.status,
    createdAt: investment.createdAt,
    openAt: investment.openAt,
    closeAt: investment.closeAt,
    investedUsd: formatUsd(accounting.investedUsd),
    valueUsd: formatUsd(accounting.currentValueUsd),
    pnlUsd: formatUsd(accounting.pnlUsd),
    pnlPct: formatPct(accounting.pnlPct),
  }
}

async function computeDraftSyntheticPnlPctByInvestmentId(args: {
  investments: Array<Investment>
  bucketById: Map<string, Bucket>
  now: Date
}): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const drafts = args.investments.filter((investment) =>
    isDraftInvestment(investment),
  )
  if (!drafts.length) return out

  for (const investment of drafts) {
    out.set(investment.id, 0)
  }

  const nowMs = args.now.getTime()
  const daysByBucketId = new Map<string, number>()

  for (const investment of drafts) {
    if (!args.bucketById.has(investment.bucketId)) continue
    const days = daysWindowSince(investment.createdAt, nowMs)
    const previous = daysByBucketId.get(investment.bucketId) ?? 1
    if (days > previous) {
      daysByBucketId.set(investment.bucketId, days)
    }
  }

  const seriesByBucketId = new Map<
    string,
    Array<{ t: Date; valueUsd: number }>
  >()
  await Promise.all(
    Array.from(daysByBucketId.entries()).map(async ([bucketId, days]) => {
      const bucket = args.bucketById.get(bucketId)
      if (!bucket) return
      try {
        const series = await getBucketSeries({ bucket, days })
        seriesByBucketId.set(bucketId, series)
      } catch {
        seriesByBucketId.set(bucketId, [])
      }
    }),
  )

  for (const investment of drafts) {
    const series = seriesByBucketId.get(investment.bucketId)
    if (!series?.length) continue

    const endAt =
      investment.status === 'CLOSED'
        ? (investment.closeAt ?? args.now)
        : args.now
    const perf = summarizeSeriesPerformance({
      series,
      startAt: investment.createdAt,
      endAt,
      interval: 'day',
    })

    if (!perf || !Number.isFinite(perf.returnPct)) continue
    out.set(investment.id, perf.returnPct * 100)
  }

  return out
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
      const allInvestments = await listInvestments({
        statuses: statusFilterForMode(input.mode),
      })
      const investments = allInvestments.filter((investment) =>
        shouldIncludeInvestmentInMode(input.mode, investment),
      )

      if (investments.length === 0) return []

      const buckets = await listBuckets()
      const bucketById = new Map(buckets.map((bucket) => [bucket.id, bucket]))
      const uniqueUserIds = Array.from(
        new Set(investments.map((investment) => investment.intentsAccountId)),
      )
      const actorIdentityByUserId =
        await getLatestLeaderboardActorIdentityByUserId(uniqueUserIds)
      const accountingSnapshot = await computeInvestmentAccounting({
        investments,
      })
      const accountingByInvestmentId = new Map(
        Array.from(accountingSnapshot.byInvestmentId.entries()).map(
          ([investmentId, accounting]) =>
            [
              investmentId,
              {
                investedUsd: accounting.investedUsd,
                currentValueUsd: accounting.currentValueUsd,
                pnlUsd: accounting.pnlUsd,
                pnlPct: accounting.pnlPct,
              },
            ] as const,
        ),
      )
      const draftSyntheticPnlPctByInvestmentId =
        input.mode === 'ALL' || input.mode === 'PAPER'
          ? await computeDraftSyntheticPnlPctByInvestmentId({
              investments,
              bucketById,
              now: accountingSnapshot.asOf,
            })
          : new Map<string, number>()

      const rows = investments.map((investment) =>
        toLeaderboardRow({
          investment,
          bucketById,
          actorIdentityByUserId,
          draftSyntheticPnlPctByInvestmentId,
          accountingByInvestmentId,
        }),
      )

      const sorted = sortRows({ mode: input.mode, rows })
      return LeaderboardRowSchema.array().parse(sorted.slice(0, input.limit))
    }),
} satisfies TRPCRouterRecord
