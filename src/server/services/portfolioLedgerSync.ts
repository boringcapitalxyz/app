import { sql } from 'kysely'
import { getAppDb } from '@/server/db/appDb'
import {
  getPikespeakDbPool,
  isPikespeakDbConfigured,
} from '@/server/db/pikespeak'

import { upsertUser } from '@/server/store/users'

type TokenDiffRow = {
  eventId: string
  intentHash: string | null
  tokenId: string
  deltaBase: string
  usdValueSigned: string | null
  usdValueAbs: string | null
  blockTimestamp: string
  txId: string
  receiptId: string
}

type FetchTokenDiffRowsArgs = {
  intentsAccountId: string
  sinceBlockTimestamp: string
  afterBlockTimestamp: string | null
  afterEventId: string | null
  limit: number
}

export type PortfolioLedgerSyncResult = {
  fetched: number
  inserted: number
  cursor: { lastBlockTimestamp: string | null; lastEventId: string | null }
}

function toIso(d: Date): string {
  return d.toISOString()
}

function isSyncDisabled(): boolean {
  return process.env.PORTFOLIO_SYNC_DISABLED === '1'
}

async function fetchTokenDiffRowsFromPikespeak(
  args: FetchTokenDiffRowsArgs,
): Promise<Array<TokenDiffRow>> {
  const pool = getPikespeakDbPool()

  const values: Array<unknown> = [
    args.intentsAccountId,
    args.sinceBlockTimestamp,
  ]

  let cursorSql = ''
  if (args.afterBlockTimestamp) {
    if (args.afterEventId) {
      cursorSql = ` AND (block_timestamp, event_id) > ($3::timestamptz, $4::uuid)`
      values.push(args.afterBlockTimestamp, args.afterEventId)
    } else {
      // If we only have a timestamp cursor (no event_id yet), treat the event_id
      // as the minimal UUID so we don't skip same-timestamp rows.
      cursorSql = ` AND (block_timestamp, event_id) > ($3::timestamptz, '00000000-0000-0000-0000-000000000000'::uuid)`
      values.push(args.afterBlockTimestamp)
    }
  }

  values.push(args.limit)
  const limitParam = values.length

  const res = await pool.query<{
    event_id: string
    intent_hash: string | null
    token_id: string
    token_delta_raw: string
    usd_value_signed: string
    usd_value_abs: string
    block_timestamp: string
    tx_id: string
    receipt_id: string
  }>(
    `
      SELECT
        event_id::text AS event_id,
        intent_hash,
        token_id,
        token_delta_raw::text AS token_delta_raw,
        usd_value_signed::text AS usd_value_signed,
        usd_value_abs::text AS usd_value_abs,
        to_char(
          block_timestamp AT TIME ZONE 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        ) AS block_timestamp,
        tx_id,
        receipt_id
      FROM gold.intent_token_diff
      WHERE account_id = $1
        AND block_timestamp >= $2::timestamptz
        ${cursorSql}
      ORDER BY block_timestamp ASC, event_id ASC
      LIMIT $${limitParam}::int
    `,
    values,
  )

  return res.rows.map((r) => ({
    eventId: r.event_id,
    intentHash: r.intent_hash,
    tokenId: r.token_id,
    deltaBase: r.token_delta_raw,
    usdValueSigned: r.usd_value_signed,
    usdValueAbs: r.usd_value_abs,
    blockTimestamp: r.block_timestamp,
    txId: r.tx_id,
    receiptId: r.receipt_id,
  }))
}

export async function syncPortfolioLedger(args: {
  intentsAccountId: string
  now?: Date
  maxRows?: number
  batchSize?: number
  sinceDays?: number
  fetchTokenDiffRows?: (
    args: FetchTokenDiffRowsArgs,
  ) => Promise<Array<TokenDiffRow>>
}): Promise<PortfolioLedgerSyncResult> {
  const now = args.now ?? new Date()
  const maxRows = args.maxRows ?? 20_000
  const batchSize = Math.max(1, Math.min(args.batchSize ?? 1_000, 5_000))
  const sinceDays = Math.max(1, Math.min(args.sinceDays ?? 365, 10_000))

  if (isSyncDisabled()) {
    return {
      fetched: 0,
      inserted: 0,
      cursor: { lastBlockTimestamp: null, lastEventId: null },
    }
  }

  const fetchTokenDiffRows =
    args.fetchTokenDiffRows ??
    (isPikespeakDbConfigured() ? fetchTokenDiffRowsFromPikespeak : null)

  if (!fetchTokenDiffRows) {
    return {
      fetched: 0,
      inserted: 0,
      cursor: { lastBlockTimestamp: null, lastEventId: null },
    }
  }

  await upsertUser({ id: args.intentsAccountId, now })

  const db = getAppDb()
  const existingState = await db
    .selectFrom('verifier_sync_state')
    .select((eb) => [
      sql<string>`
        to_char(
          ${eb.ref('last_block_timestamp')} AT TIME ZONE 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        )
      `.as('last_block_timestamp_iso'),
      'last_event_id',
    ])
    .where('user_id', '=', args.intentsAccountId)
    .executeTakeFirst()

  const sinceBlockTimestamp =
    existingState?.last_block_timestamp_iso ??
    toIso(new Date(now.getTime() - sinceDays * 24 * 60 * 60 * 1000))

  let afterBlockTimestamp = existingState?.last_block_timestamp_iso ?? null
  let afterEventId = existingState?.last_event_id ?? null

  let fetched = 0
  let inserted = 0

  while (fetched < maxRows) {
    const limit = Math.min(batchSize, maxRows - fetched)

    const rows = await fetchTokenDiffRows({
      intentsAccountId: args.intentsAccountId,
      sinceBlockTimestamp,
      afterBlockTimestamp,
      afterEventId,
      limit,
    })

    if (rows.length === 0) break

    const last = rows[rows.length - 1]
    const cursorDidNotAdvance =
      Boolean(afterBlockTimestamp && afterEventId) &&
      last.blockTimestamp === afterBlockTimestamp &&
      last.eventId === afterEventId

    // Prevent an unbounded loop if a cursor precision mismatch (or bad upstream
    // paging behavior) keeps returning the same terminal row.
    if (cursorDidNotAdvance) break

    fetched += rows.length

    const insertRes = await db
      .insertInto('ledger_entries')
      .values(
        rows.map((r) => ({
          event_type: 'TOKEN_DIFF',
          event_id: r.eventId,
          user_id: args.intentsAccountId,
          intent_hash: r.intentHash,
          token_id: r.tokenId,
          delta_base: r.deltaBase,
          usd_value_signed: r.usdValueSigned,
          usd_value_abs: r.usdValueAbs,
          block_timestamp: r.blockTimestamp,
          tx_id: r.txId,
          receipt_id: r.receiptId,
        })),
      )
      .onConflict((oc) => oc.columns(['event_type', 'event_id']).doNothing())
      .executeTakeFirst()

    inserted += Number(insertRes.numInsertedOrUpdatedRows ?? 0n)

    afterBlockTimestamp = last.blockTimestamp
    afterEventId = last.eventId
  }

  if (afterBlockTimestamp && afterEventId) {
    const nowIso = toIso(now)
    await db
      .insertInto('verifier_sync_state')
      .values({
        user_id: args.intentsAccountId,
        last_block_timestamp: afterBlockTimestamp,
        last_event_id: afterEventId,
        updated_at: nowIso,
      })
      .onConflict((oc) =>
        oc.column('user_id').doUpdateSet({
          last_block_timestamp: afterBlockTimestamp,
          last_event_id: afterEventId,
          updated_at: nowIso,
        }),
      )
      .execute()
  }

  return {
    fetched,
    inserted,
    cursor: {
      lastBlockTimestamp: afterBlockTimestamp,
      lastEventId: afterEventId,
    },
  }
}
