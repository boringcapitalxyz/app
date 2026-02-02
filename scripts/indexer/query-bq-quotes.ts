import fs from 'node:fs'
import path from 'node:path'

import { BigQuery } from '@google-cloud/bigquery'

import { loadDotenv } from '../db/env'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name} (set it in app/.env)`)
  return value
}

function parseLimit(raw: string | undefined): number {
  const n = raw ? Number(raw) : 25
  if (!Number.isFinite(n)) return 25
  return Math.max(1, Math.min(200, Math.trunc(n)))
}

function parseRecipient(raw: string | undefined): string {
  const value = (raw ?? '').trim()
  if (!value) {
    throw new Error(
      'Usage: pnpm exec tsx scripts/indexer/query-bq-quotes.ts <recipientHex> [limit]',
    )
  }
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(
      `Invalid recipient (expected 64 hex chars): ${value.slice(0, 12)}…`,
    )
  }
  return value.toLowerCase()
}

function resolveCredentialsPath(): string {
  const raw =
    process.env.BQ_CREDENTIALS_PATH ??
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (!raw) {
    throw new Error(
      'Missing GOOGLE_APPLICATION_CREDENTIALS (or BQ_CREDENTIALS_PATH).',
    )
  }

  const resolved = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
  if (!fs.existsSync(resolved)) {
    throw new Error(`BigQuery credentials file not found: ${resolved}`)
  }

  return resolved
}

loadDotenv()

const recipient = parseRecipient(process.argv[2])
const limit = parseLimit(process.argv[3])

const billingProject = requireEnv('BQ_BILLING_PROJECT')
const dataProject = requireEnv('BQ_DATA_PROJECT')
const dataset = requireEnv('BQ_DATASET')
const credentialsPath = resolveCredentialsPath()

const bigquery = new BigQuery({
  projectId: billingProject,
  keyFilename: credentialsPath,
})

try {
  const quotesQuery = `
    select
      cast(id as string) as id,
      originAsset as origin_asset,
      destinationAsset as destination_asset,
      recipient,
      referral,
      depositAddress as deposit_address,
      accountId as account_id,
      timestamp,
      actualAmountInFormatted as actual_amount_in_formatted,
      actualAmountOutFormatted as actual_amount_out_formatted,
      actualAmountInUsd as actual_amount_in_usd,
      actualAmountOutUsd as actual_amount_out_usd,
      intentHashes as intent_hashes,
      nearTxHashes as near_tx_hashes
    from \`${dataProject}.${dataset}.quotes\`
    where recipient = @recipient
    order by timestamp desc
    limit ${limit}
  `

  const [quoteRows] = await bigquery.query({
    query: quotesQuery,
    params: { recipient },
    useLegacySql: false,
  })

  const quotes = quoteRows as Array<Record<string, unknown>>

  process.stdout.write(`${JSON.stringify(quotes, null, 2)}\n`)
} finally {
  // bigquery client doesn't require explicit close
}
