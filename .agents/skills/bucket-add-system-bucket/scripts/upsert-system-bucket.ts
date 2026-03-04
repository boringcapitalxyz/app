import pg from 'pg'

import { getAppDatabaseUrl, loadDotenv } from '../../../../scripts/db/env'
import { getCanonicalBucketComponentAssetIdMap } from '../../../../src/server/services/componentAssetCanonicalization'

const { Client } = pg

const SYSTEM_USER_ID = 'system'
const DEFAULT_DESCRIPTION = ''
const DEFAULT_BENCHMARK_IDS = ['bitcoin', 'sp500', 'gold'] as const
const DEFAULT_VERSION = 1
const DEFAULT_COMPARE_DAYS = 365
const DEFAULT_SPEND_AMOUNT = '0'
const DEFAULT_SLIPPAGE_BPS = 50

const BUCKET_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const RISK_TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

type ParsedArgs = {
  values: Map<string, string>
  flags: Set<string>
}

type BucketComponentInput = {
  assetId: string
  weightBps: number
}

type CliInput = {
  id: string
  name: string
  description: string
  riskTag: string
  benchmarkIds: Array<string>
  version: number
  components: Array<BucketComponentInput>
  apply: boolean
}

type ExistingBucketState = {
  ownerAccountId: string | null
  versionExists: boolean
}

function parseArgs(argv: Array<string>): ParsedArgs {
  const values = new Map<string, string>()
  const flags = new Set<string>()

  for (let idx = 0; idx < argv.length; idx += 1) {
    const raw = argv[idx]
    if (!raw || !raw.startsWith('--')) {
      throw new Error(`Unexpected argument: ${String(raw)}`)
    }

    const eqIdx = raw.indexOf('=')
    if (eqIdx > -1) {
      const key = raw.slice(2, eqIdx).trim()
      const value = raw.slice(eqIdx + 1).trim()
      if (!key) throw new Error(`Invalid argument key: ${raw}`)
      values.set(key, value)
      continue
    }

    const key = raw.slice(2).trim()
    if (!key) throw new Error(`Invalid argument key: ${raw}`)

    const next = argv[idx + 1]
    if (next && !next.startsWith('--')) {
      values.set(key, next)
      idx += 1
      continue
    }

    flags.add(key)
  }

  return { values, flags }
}

function getRequiredArg(args: ParsedArgs, key: string): string {
  const value = args.values.get(key)?.trim()
  if (!value) {
    throw new Error(`Missing required argument: --${key}`)
  }
  return value
}

function getOptionalArg(args: ParsedArgs, key: string): string | undefined {
  const value = args.values.get(key)
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function parsePositiveInt(raw: string, fieldName: string): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${fieldName} must be a positive integer. Received: ${raw}`)
  }
  return parsed
}

function parseComponentsJson(raw: string): Array<BucketComponentInput> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`components-json is not valid JSON: ${message}`)
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('components-json must be a non-empty JSON array')
  }

  const out: Array<BucketComponentInput> = []
  for (let idx = 0; idx < parsed.length; idx += 1) {
    const component = parsed[idx]
    if (
      !component ||
      typeof component !== 'object' ||
      Array.isArray(component)
    ) {
      throw new Error(`components-json[${idx}] must be an object`)
    }

    const record = component as Record<string, unknown>
    const assetId =
      typeof record.assetId === 'string' ? record.assetId.trim() : ''
    if (!assetId) {
      throw new Error(
        `components-json[${idx}].assetId must be a non-empty string`,
      )
    }

    const weightValue = record.weightBps
    const weightBps =
      typeof weightValue === 'number' && Number.isInteger(weightValue)
        ? weightValue
        : Number.NaN
    if (!Number.isFinite(weightBps) || weightBps < 1 || weightBps > 10_000) {
      throw new Error(
        `components-json[${idx}].weightBps must be an integer in [1, 10000]`,
      )
    }

    out.push({ assetId, weightBps })
  }

  return out
}

function parseBenchmarkIds(raw: string | undefined): Array<string> {
  const source = raw ?? DEFAULT_BENCHMARK_IDS.join(',')
  const ids = source
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0)

  if (ids.length === 0) {
    throw new Error('benchmark-ids must include at least one benchmark id')
  }

  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) {
      throw new Error(`benchmark-ids contains duplicates: ${id}`)
    }
    seen.add(id)
  }

  return ids
}

async function assertCanonicalComponentAssetIds(
  components: Array<BucketComponentInput>,
): Promise<void> {
  const assetIds = components.map((component) => component.assetId)
  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(assetIds)

  const nonCanonical: Array<{ input: string; canonical: string }> = []
  for (const assetId of assetIds) {
    const canonical = canonicalByAssetId.get(assetId) ?? assetId
    if (assetId.startsWith('1cs_v1:') || canonical !== assetId) {
      nonCanonical.push({ input: assetId, canonical })
    }
  }

  if (nonCanonical.length === 0) return

  const lines = nonCanonical.map(({ input, canonical }) => {
    return `  - ${input} -> ${canonical}`
  })
  throw new Error(
    `components-json must use canonical asset IDs only:\n${lines.join('\n')}`,
  )
}

async function parseInput(): Promise<CliInput> {
  const args = parseArgs(process.argv.slice(2))

  if (args.flags.has('help') || args.flags.has('h')) {
    printUsage()
    process.exit(0)
  }

  const id = getRequiredArg(args, 'id')
  const name = getRequiredArg(args, 'name')
  const riskTag = getRequiredArg(args, 'risk-tag')
  const componentsRaw = getRequiredArg(args, 'components-json')

  if (!BUCKET_ID_RE.test(id)) {
    throw new Error(
      `id must match ${BUCKET_ID_RE.source} (lowercase letters, digits, hyphens)`,
    )
  }
  if (!RISK_TAG_RE.test(riskTag)) {
    throw new Error(
      `risk-tag must match ${RISK_TAG_RE.source} (lowercase letters, digits, hyphens)`,
    )
  }

  const description = getOptionalArg(args, 'description') ?? DEFAULT_DESCRIPTION
  const version = parsePositiveInt(
    getOptionalArg(args, 'version') ?? String(DEFAULT_VERSION),
    'version',
  )
  const benchmarkIds = parseBenchmarkIds(getOptionalArg(args, 'benchmark-ids'))
  const components = parseComponentsJson(componentsRaw)

  const seenAssetIds = new Set<string>()
  let totalWeightBps = 0
  for (const component of components) {
    if (seenAssetIds.has(component.assetId)) {
      throw new Error(
        `components-json has duplicate assetId: ${component.assetId}`,
      )
    }
    seenAssetIds.add(component.assetId)
    totalWeightBps += component.weightBps
  }
  if (totalWeightBps !== 10_000) {
    throw new Error(
      `components-json weights must sum to 10000 bps. Received: ${totalWeightBps}`,
    )
  }

  await assertCanonicalComponentAssetIds(components)

  return {
    id,
    name,
    description,
    riskTag,
    benchmarkIds,
    version,
    components,
    apply: args.flags.has('apply'),
  }
}

function printUsage(): void {
  console.log(`Usage:
  pnpm exec tsx .codex/skills/bucket-add-system-bucket/scripts/upsert-system-bucket.ts \\
    --id <bucket-id> \\
    --name "<bucket name>" \\
    --risk-tag <risk-tag> \\
    --components-json '[{"assetId":"nep141:zec.omft.near","weightBps":5000},{"assetId":"nep141:wrap.near","weightBps":5000}]' \\
    [--description "<description>"] \\
    [--benchmark-ids "bitcoin,sp500,gold"] \\
    [--version 1] \\
    [--apply]

Notes:
  - Dry-run is default. Add --apply to write changes.
  - components-json must use canonical asset IDs only.
`)
}

async function loadExistingBucketState(
  client: pg.Client,
  input: CliInput,
): Promise<ExistingBucketState> {
  const ownerRes = await client.query<{ owner_account_id: string }>(
    `select owner_account_id
     from buckets
     where id = $1`,
    [input.id],
  )

  const ownerAccountId = ownerRes.rows[0]?.owner_account_id ?? null
  if (ownerAccountId && ownerAccountId !== SYSTEM_USER_ID) {
    throw new Error(
      `Bucket "${input.id}" exists and is owned by "${ownerAccountId}", not "${SYSTEM_USER_ID}"`,
    )
  }

  const versionRes = await client.query(
    `select 1
     from bucket_versions
     where bucket_id = $1 and version = $2`,
    [input.id, input.version],
  )

  return {
    ownerAccountId,
    versionExists: (versionRes.rowCount ?? 0) > 0,
  }
}

async function writeBucket(client: pg.Client, input: CliInput): Promise<void> {
  await client.query(
    `insert into users (id, last_seen_at)
     values ($1, now())
     on conflict (id) do nothing`,
    [SYSTEM_USER_ID],
  )

  await client.query(
    `insert into buckets (id, owner_account_id, created_at, updated_at)
     values ($1, $2, now(), now())
     on conflict (id) do update
       set owner_account_id = excluded.owner_account_id,
           updated_at = now()
     where buckets.owner_account_id = $2`,
    [input.id, SYSTEM_USER_ID],
  )

  await client.query(
    `insert into bucket_versions (
       bucket_id,
       version,
       name,
       description,
       risk_tag,
       compare_days,
       default_funding_token_id,
       default_spend_amount,
       default_slippage_bps,
       created_at,
       updated_at
     )
     values ($1, $2, $3, $4, $5, $6, null, $7, $8, now(), now())
     on conflict (bucket_id, version) do update
       set name = excluded.name,
           description = excluded.description,
           risk_tag = excluded.risk_tag,
           compare_days = excluded.compare_days,
           default_funding_token_id = excluded.default_funding_token_id,
           default_spend_amount = excluded.default_spend_amount,
           default_slippage_bps = excluded.default_slippage_bps,
           updated_at = now()`,
    [
      input.id,
      input.version,
      input.name,
      input.description,
      input.riskTag,
      DEFAULT_COMPARE_DAYS,
      DEFAULT_SPEND_AMOUNT,
      DEFAULT_SLIPPAGE_BPS,
    ],
  )

  await client.query(
    `delete from bucket_version_components
     where bucket_id = $1 and version = $2`,
    [input.id, input.version],
  )

  for (let idx = 0; idx < input.components.length; idx += 1) {
    const component = input.components[idx]
    await client.query(
      `insert into bucket_version_components (
         bucket_id,
         version,
         asset_id,
         weight_bps,
         sort_order
       )
       values ($1, $2, $3, $4, $5)`,
      [input.id, input.version, component.assetId, component.weightBps, idx],
    )
  }

  await client.query(
    `delete from bucket_version_benchmarks
     where bucket_id = $1 and version = $2`,
    [input.id, input.version],
  )

  for (let idx = 0; idx < input.benchmarkIds.length; idx += 1) {
    const benchmarkId = input.benchmarkIds[idx]
    await client.query(
      `insert into bucket_version_benchmarks (
         bucket_id,
         version,
         benchmark_id,
         sort_order
       )
       values ($1, $2, $3, $4)`,
      [input.id, input.version, benchmarkId, idx],
    )
  }
}

function logSummary(input: CliInput, existing: ExistingBucketState): void {
  console.log(`bucket_id=${input.id}`)
  console.log(`mode=${input.apply ? 'APPLY' : 'DRY_RUN'}`)
  console.log(`owner=${existing.ownerAccountId ?? '(new)'}`)
  console.log(
    `version=${input.version} (${existing.versionExists ? 'update' : 'new'})`,
  )
  console.log(`components=${input.components.length}`)
  console.log(`benchmarks=${input.benchmarkIds.join(',')}`)
}

loadDotenv()

async function main(): Promise<void> {
  const input = await parseInput()

  const client = new Client({
    connectionString: getAppDatabaseUrl(),
    application_name: 'bucket::skill::upsert-system-bucket',
  })

  await client.connect()

  let inTransaction = false
  try {
    const existing = await loadExistingBucketState(client, input)
    logSummary(input, existing)

    if (!input.apply) {
      console.log('Dry run complete. Re-run with --apply to persist changes.')
      return
    }

    await client.query('begin')
    inTransaction = true

    await writeBucket(client, input)

    await client.query('commit')
    inTransaction = false
    console.log('Apply complete.')
  } catch (err) {
    if (inTransaction) {
      await client.query('rollback')
    }
    throw err
  } finally {
    await client.end()
  }
}

await main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  console.error(`Error: ${message}`)
  process.exit(1)
})
