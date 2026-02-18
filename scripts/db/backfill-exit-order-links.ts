import pg from 'pg'

import { getAppDatabaseUrl, loadDotenv } from './env'

loadDotenv()

const { Client } = pg

type JsonObject = Record<string, unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value
  if (typeof value !== 'string') return null
  try {
    return BigInt(value)
  } catch {
    return null
  }
}

function buildExitAmountsByAssetId(
  swapLegs: unknown,
): Map<string, bigint> | null {
  if (!Array.isArray(swapLegs)) return null

  const out = new Map<string, bigint>()

  for (const leg of swapLegs) {
    if (!isRecord(leg)) return null

    const fundingTokenId = leg.fundingTokenId
    if (typeof fundingTokenId !== 'string' || !fundingTokenId.trim()) {
      return null
    }

    const amountBase = parseBigInt(leg.amountIn)
    if (amountBase === null) return null

    if (amountBase <= 0n) continue
    out.set(fundingTokenId, (out.get(fundingTokenId) ?? 0n) + amountBase)
  }

  return out
}

function buildInvestmentOutputsByAssetId(
  quote: unknown,
): Map<string, bigint> | null {
  if (!isRecord(quote)) return null
  const legs = quote.legs
  if (!Array.isArray(legs)) return null

  const out = new Map<string, bigint>()
  for (const leg of legs) {
    if (!isRecord(leg)) return null
    const assetId = leg.assetId
    if (typeof assetId !== 'string' || !assetId.trim()) return null

    const amountBase = parseBigInt(leg.estimatedOutAmount)
    if (amountBase === null) return null
    if (amountBase <= 0n) continue

    out.set(assetId, (out.get(assetId) ?? 0n) + amountBase)
  }

  return out
}

function mapsEqual(a: Map<string, bigint>, b: Map<string, bigint>): boolean {
  if (a.size !== b.size) return false
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false
  }
  return true
}

const dbUrl = getAppDatabaseUrl()
const client = new Client({
  connectionString: dbUrl,
  application_name: 'bucket::backfill-exit-links',
})

console.log('Connecting to DB…')
await client.connect()

try {
  console.log('Backfilling quote.kind for legacy rows…')

  const kindRes = await client.query<{ updated: number }>(`
    WITH updated AS (
      UPDATE orders
      SET quote = jsonb_set(
        quote,
        '{kind}',
        to_jsonb(
          CASE
            WHEN quote->>'spendAmount' = 'ALL' THEN 'EXIT'
            ELSE 'INVEST'
          END
        ),
        true
      )
      WHERE quote->>'kind' IS NULL
      RETURNING 1
    )
    SELECT COUNT(*)::int AS updated FROM updated
  `)

  console.log(`Updated ${kindRes.rows[0]?.updated ?? 0} rows.`)

  console.log('Finding EXIT orders missing exitForOrderId…')

  const exits = await client.query<{
    id: string
    bucket_id: string
    intents_account_id: string
    created_at: Date
    quote: JsonObject
    swap_legs: unknown
  }>(`
    SELECT id, bucket_id, intents_account_id, created_at, quote, swap_legs
    FROM orders
    WHERE quote->>'kind' = 'EXIT'
      AND (quote->>'exitForOrderId') IS NULL
    ORDER BY created_at ASC
  `)

  let updatedLinks = 0
  let unmatched = 0
  let invalidRows = 0

  for (const exitOrder of exits.rows) {
    const exitAmounts = buildExitAmountsByAssetId(exitOrder.swap_legs)
    if (!exitAmounts || exitAmounts.size === 0) {
      invalidRows += 1
      continue
    }

    const candidates = await client.query<{
      id: string
      created_at: Date
      quote: JsonObject
    }>(
      `
      SELECT id, created_at, quote
      FROM orders
      WHERE status = 'SUCCESS'
        AND intents_account_id = $1
        AND bucket_id = $2
        AND quote->>'kind' = 'INVEST'
        AND created_at <= $3
      ORDER BY created_at DESC
      LIMIT 200
    `,
      [exitOrder.intents_account_id, exitOrder.bucket_id, exitOrder.created_at],
    )

    const match = (() => {
      for (const inv of candidates.rows) {
        const invOutputs = buildInvestmentOutputsByAssetId(inv.quote)
        if (!invOutputs) continue
        if (!mapsEqual(exitAmounts, invOutputs)) continue
        return inv
      }
      return null
    })()

    if (!match) {
      unmatched += 1
      continue
    }

    await client.query(
      `
      UPDATE orders
      SET quote = jsonb_set(
        quote,
        '{exitForOrderId}',
        to_jsonb($1::text),
        true
      )
      WHERE id = $2
    `,
      [match.id, exitOrder.id],
    )

    updatedLinks += 1
  }

  console.log(
    `Linked ${updatedLinks} EXIT orders. Unmatched: ${unmatched}. Invalid: ${invalidRows}.`,
  )

  const final = await client.query<{
    orders: number
    missing_kind: number
    exit_missing_link: number
  }>(`
    SELECT
      (SELECT COUNT(*)::int FROM orders) AS orders,
      (SELECT COUNT(*)::int FROM orders WHERE quote->>'kind' IS NULL) AS missing_kind,
      (
        SELECT COUNT(*)::int
        FROM orders
        WHERE quote->>'kind' = 'EXIT'
          AND (quote->>'exitForOrderId') IS NULL
      ) AS exit_missing_link
  `)

  console.log('Final counts:', final.rows[0])

  if ((final.rows[0]?.missing_kind ?? 0) > 0) {
    throw new Error(
      'Backfill incomplete: some orders are still missing quote.kind.',
    )
  }
} finally {
  await client.end()
}
