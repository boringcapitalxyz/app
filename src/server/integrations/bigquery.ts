import fs from 'node:fs'
import path from 'node:path'

import { BigQuery } from '@google-cloud/bigquery'

import { getServerEnv } from '../env'

type BigQueryConfig = {
  billingProject: string
  dataProject: string
  dataset: string
  credentialsPath?: string
}

function trimEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed?.length ? trimmed : undefined
}

function resolveCredentialsPath(): string | undefined {
  const env = getServerEnv()
  const raw = trimEnv(
    env.BQ_CREDENTIALS_PATH ?? env.GOOGLE_APPLICATION_CREDENTIALS,
  )
  if (!raw) return undefined

  const resolved = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
  if (!fs.existsSync(resolved)) return undefined

  return resolved
}

function getBigQueryConfigFromEnv(): BigQueryConfig | null {
  const env = getServerEnv()
  const billingProject = trimEnv(env.BQ_BILLING_PROJECT)
  const dataProject = trimEnv(env.BQ_DATA_PROJECT)
  const dataset = trimEnv(env.BQ_DATASET)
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

function parseTimestamp(ts: unknown): Date | null {
  if (ts instanceof Date) return ts
  if (typeof ts === 'string') {
    const d = new Date(ts)
    return Number.isFinite(d.getTime()) ? d : null
  }
  if (ts && typeof ts === 'object') {
    const value = (ts as { value?: unknown }).value
    if (typeof value === 'string') {
      const d = new Date(value)
      return Number.isFinite(d.getTime()) ? d : null
    }
  }
  return null
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export type OneClickQuoteRow = {
  id: string
  originAsset: string | null
  destinationAsset: string | null
  recipient: string | null
  referral: string | null
  depositAddress: string | null
  accountId: string | null
  timestamp: Date | null
  actualAmountInUsd: number | null
  actualAmountOutUsd: number | null
}

export async function listOneClickQuotesByRecipient(args: {
  recipient: string
  since?: Date
  limit?: number
  referral?: string
}): Promise<Array<OneClickQuoteRow>> {
  const cfg = getBigQueryConfigFromEnv()
  if (!cfg) {
    throw new Error(
      'BigQuery not configured. Set BQ_BILLING_PROJECT, BQ_DATA_PROJECT, BQ_DATASET, and GOOGLE_APPLICATION_CREDENTIALS (or BQ_CREDENTIALS_PATH).',
    )
  }

  const recipient = args.recipient.trim().toLowerCase()
  if (!recipient) return []

  const limit = Math.max(1, Math.min(5000, Math.trunc(args.limit ?? 2000)))

  const where: Array<string> = ['recipient = @recipient']
  const params: Record<string, unknown> = { recipient }

  if (args.since) {
    where.push('timestamp >= @since')
    params.since = args.since
  }

  const referral = trimEnv(args.referral)
  if (referral) {
    where.push('referral = @referral')
    params.referral = referral
  }

  const query = `
    select
      cast(id as string) as id,
      originAsset as originAsset,
      destinationAsset as destinationAsset,
      recipient,
      referral,
      depositAddress as depositAddress,
      accountId as accountId,
      timestamp,
      actualAmountInUsd as actualAmountInUsd,
      actualAmountOutUsd as actualAmountOutUsd
    from \`${cfg.dataProject}.${cfg.dataset}.quotes\`
    where ${where.join(' and ')}
    order by timestamp asc
    limit ${limit}
  `

  const client = getBigQueryClient()
  const [rows] = await client.query({
    query,
    params,
    useLegacySql: false,
  })

  return (rows as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id ?? ''),
    originAsset: (row.originAsset as string | null) ?? null,
    destinationAsset: (row.destinationAsset as string | null) ?? null,
    recipient: (row.recipient as string | null) ?? null,
    referral: (row.referral as string | null) ?? null,
    depositAddress: (row.depositAddress as string | null) ?? null,
    accountId: (row.accountId as string | null) ?? null,
    timestamp: parseTimestamp(row.timestamp),
    actualAmountInUsd: parseNumber(row.actualAmountInUsd),
    actualAmountOutUsd: parseNumber(row.actualAmountOutUsd),
  }))
}
