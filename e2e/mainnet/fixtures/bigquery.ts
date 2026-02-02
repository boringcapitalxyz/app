import fs from 'node:fs'
import path from 'node:path'

import { BigQuery } from '@google-cloud/bigquery'

type BigQueryConfig = {
  billingProject: string
  dataProject: string
  dataset: string
  credentialsPath?: string
}

function trimEnv(name: string): string | undefined {
  const v = process.env[name]
  if (!v) return undefined
  const trimmed = v.trim()
  return trimmed.length ? trimmed : undefined
}

function resolveCredentialsPath(): string | undefined {
  const raw =
    trimEnv('BQ_CREDENTIALS_PATH') ?? trimEnv('GOOGLE_APPLICATION_CREDENTIALS')
  if (!raw) return undefined

  const resolved = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
  if (!fs.existsSync(resolved)) return undefined

  return resolved
}

function getBigQueryConfigFromEnv(): BigQueryConfig | null {
  const billingProject = trimEnv('BQ_BILLING_PROJECT')
  const dataProject = trimEnv('BQ_DATA_PROJECT')
  const dataset = trimEnv('BQ_DATASET')
  const credentialsPath = resolveCredentialsPath()

  if (!billingProject || !dataProject || !dataset) return null
  return { billingProject, dataProject, dataset, credentialsPath }
}

export function isBigQueryConfigured(): boolean {
  return Boolean(getBigQueryConfigFromEnv())
}

let bigqueryClient: BigQuery | null = null

function getBigQueryClient(): BigQuery {
  if (bigqueryClient) return bigqueryClient

  const cfg = getBigQueryConfigFromEnv()
  if (!cfg) {
    throw new Error(
      'BigQuery not configured. Set BQ_BILLING_PROJECT, BQ_DATA_PROJECT, BQ_DATASET, and GOOGLE_APPLICATION_CREDENTIALS (or BQ_CREDENTIALS_PATH).',
    )
  }

  bigqueryClient = new BigQuery({
    projectId: cfg.billingProject,
    keyFilename: cfg.credentialsPath,
  })
  return bigqueryClient
}

export async function getBqQuotesByRecipient(args: {
  recipient: string
  depositAddresses?: Array<string>
  minTimestamp?: Date
  limit?: number
}): Promise<
  Array<{
    id: string
    origin_asset: string | null
    destination_asset: string | null
    recipient: string | null
    referral: string | null
    deposit_address: string | null
    account_id: string | null
    timestamp: Date | null
  }>
> {
  const cfg = getBigQueryConfigFromEnv()
  if (!cfg) {
    throw new Error(
      'BigQuery not configured. Set BQ_BILLING_PROJECT, BQ_DATA_PROJECT, BQ_DATASET, and GOOGLE_APPLICATION_CREDENTIALS (or BQ_CREDENTIALS_PATH).',
    )
  }

  const recipient = args.recipient.trim().toLowerCase()
  if (!recipient) return []

  const limit = Math.max(1, Math.min(200, Math.trunc(args.limit ?? 50)))
  const depositAddresses = (args.depositAddresses ?? [])
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 50)

  const where: Array<string> = ['recipient = @recipient']
  const params: Record<string, unknown> = { recipient }

  if (args.minTimestamp) {
    where.push('timestamp >= @minTimestamp')
    params.minTimestamp = args.minTimestamp
  }

  if (depositAddresses.length > 0) {
    where.push('depositAddress in unnest(@depositAddresses)')
    params.depositAddresses = depositAddresses
  }

  const query = `
    select
      cast(id as string) as id,
      originAsset as origin_asset,
      destinationAsset as destination_asset,
      recipient,
      referral,
      depositAddress as deposit_address,
      accountId as account_id,
      timestamp
    from \`${cfg.dataProject}.${cfg.dataset}.quotes\`
    where ${where.join(' and ')}
    order by timestamp desc
    limit ${limit}
  `

  const client = getBigQueryClient()
  const [rows] = await client.query({
    query,
    params,
    useLegacySql: false,
  })

  return (rows as Array<Record<string, unknown>>).map((row) => {
    const ts = row.timestamp
    let timestamp: Date | null = null
    if (ts instanceof Date) timestamp = ts
    else if (typeof ts === 'string') timestamp = new Date(ts)
    else if (ts && typeof ts === 'object') {
      const value = (ts as { value?: unknown }).value
      if (typeof value === 'string') timestamp = new Date(value)
    }

    return {
      id: String(row.id ?? ''),
      origin_asset: (row.origin_asset as string | null) ?? null,
      destination_asset: (row.destination_asset as string | null) ?? null,
      recipient: (row.recipient as string | null) ?? null,
      referral: (row.referral as string | null) ?? null,
      deposit_address: (row.deposit_address as string | null) ?? null,
      account_id: (row.account_id as string | null) ?? null,
      timestamp,
    }
  })
}
