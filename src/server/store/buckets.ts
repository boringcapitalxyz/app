import { randomUUID } from 'node:crypto'

import type { Bucket } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import {
  canonicalizeBucketComponentAssetIds,
  getCanonicalBucketComponentAssetIdMap,
} from '@/server/services/componentAssetCanonicalization'
import { clampInt } from '@/server/utils/numbers'

export type BucketPageConfig = {
  compareDays: number
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
}

const DEFAULT_PAGE_CONFIG: BucketPageConfig = {
  compareDays: 365,
  defaultSpendAmount: '0',
  defaultSlippageBps: 50,
}

function mergeCanonicalComponents(
  components: Array<{ assetId: string; weightBps: number }>,
): Array<{ assetId: string; weightBps: number }> {
  const out: Array<{ assetId: string; weightBps: number }> = []
  const indexByAssetId = new Map<string, number>()

  for (const component of components) {
    const existingIdx = indexByAssetId.get(component.assetId)
    if (existingIdx === undefined) {
      indexByAssetId.set(component.assetId, out.length)
      out.push(component)
      continue
    }

    const existing = out[existingIdx]
    existing.weightBps += component.weightBps
  }

  return out
}

function rowToPageConfig(row: {
  compare_days: number
  default_funding_token_id: string | null
  default_spend_amount: string
  default_slippage_bps: number
}): BucketPageConfig {
  return {
    compareDays: clampInt(
      row.compare_days,
      1,
      365,
      DEFAULT_PAGE_CONFIG.compareDays,
    ),
    defaultFundingTokenId: row.default_funding_token_id ?? undefined,
    defaultSpendAmount:
      typeof row.default_spend_amount === 'string'
        ? row.default_spend_amount
        : DEFAULT_PAGE_CONFIG.defaultSpendAmount,
    defaultSlippageBps: clampInt(
      row.default_slippage_bps,
      0,
      2000,
      DEFAULT_PAGE_CONFIG.defaultSlippageBps,
    ),
  }
}

export async function listBuckets(args?: {
  ownerAccountId?: string
}): Promise<Array<Bucket>> {
  const db = getAppDb()
  const ownerAccountId = args?.ownerAccountId?.trim()

  let allowedBucketIds: Set<string> | null = null
  if (ownerAccountId) {
    const ownerRows = await db
      .selectFrom('buckets')
      .select('id')
      .where('owner_account_id', '=', ownerAccountId)
      .execute()
    if (ownerRows.length === 0) return []
    allowedBucketIds = new Set(ownerRows.map((row) => row.id))
  }

  const versionRows = await db
    .selectFrom('bucket_versions')
    .selectAll()
    .orderBy('version', 'desc')
    .execute()
  if (versionRows.length === 0) return []

  const latestByBucketId = new Map<string, (typeof versionRows)[number]>()
  for (const row of versionRows) {
    if (allowedBucketIds && !allowedBucketIds.has(row.bucket_id)) continue
    if (latestByBucketId.has(row.bucket_id)) continue
    latestByBucketId.set(row.bucket_id, row)
  }

  const bucketIds = Array.from(latestByBucketId.keys())
  if (bucketIds.length === 0) return []

  const componentRows = await db
    .selectFrom('bucket_version_components')
    .selectAll()
    .where('bucket_id', 'in', bucketIds)
    .orderBy('sort_order', 'asc')
    .execute()
  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    componentRows.map((row) => row.asset_id),
  )

  const benchmarkRows = await db
    .selectFrom('bucket_version_benchmarks')
    .selectAll()
    .where('bucket_id', 'in', bucketIds)
    .orderBy('sort_order', 'asc')
    .execute()

  const componentsByKey = new Map<
    string,
    Array<{ assetId: string; weightBps: number }>
  >()
  for (const row of componentRows) {
    const latest = latestByBucketId.get(row.bucket_id)
    if (!latest || row.version !== latest.version) continue
    const key = `${row.bucket_id}::${row.version}`
    const list = componentsByKey.get(key) ?? []
    list.push({
      assetId: canonicalByAssetId.get(row.asset_id) ?? row.asset_id,
      weightBps: row.weight_bps,
    })
    componentsByKey.set(key, list)
  }

  const benchmarksByKey = new Map<string, Array<string>>()
  for (const row of benchmarkRows) {
    const latest = latestByBucketId.get(row.bucket_id)
    if (!latest || row.version !== latest.version) continue
    const key = `${row.bucket_id}::${row.version}`
    const list = benchmarksByKey.get(key) ?? []
    list.push(row.benchmark_id)
    benchmarksByKey.set(key, list)
  }

  const out: Array<Bucket> = []
  for (const [bucketId, v] of latestByBucketId.entries()) {
    const key = `${bucketId}::${v.version}`
    out.push({
      id: bucketId,
      name: v.name,
      description: v.description,
      riskTag: v.risk_tag,
      benchmarkIds: benchmarksByKey.get(key) ?? [],
      components: mergeCanonicalComponents(componentsByKey.get(key) ?? []),
    })
  }

  out.sort((a, b) => a.id.localeCompare(b.id))
  return out
}

export async function getBucketById(
  bucketId: string,
  args?: { bucketVersion?: number },
): Promise<{ bucket: Bucket; pageConfig: BucketPageConfig } | null> {
  const db = getAppDb()

  const row = args?.bucketVersion
    ? await db
        .selectFrom('bucket_versions')
        .selectAll()
        .where('bucket_id', '=', bucketId)
        .where('version', '=', args.bucketVersion)
        .executeTakeFirst()
    : await db
        .selectFrom('bucket_versions')
        .selectAll()
        .where('bucket_id', '=', bucketId)
        .orderBy('version', 'desc')
        .executeTakeFirst()
  if (!row) return null

  const components = await db
    .selectFrom('bucket_version_components')
    .selectAll()
    .where('bucket_id', '=', bucketId)
    .where('version', '=', row.version)
    .orderBy('sort_order', 'asc')
    .execute()
  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    components.map((component) => component.asset_id),
  )

  const benchmarks = await db
    .selectFrom('bucket_version_benchmarks')
    .selectAll()
    .where('bucket_id', '=', bucketId)
    .where('version', '=', row.version)
    .orderBy('sort_order', 'asc')
    .execute()

  const bucket: Bucket = {
    id: row.bucket_id,
    name: row.name,
    description: row.description,
    riskTag: row.risk_tag,
    benchmarkIds: benchmarks.map((b) => b.benchmark_id),
    components: mergeCanonicalComponents(
      components.map((component) => ({
        assetId:
          canonicalByAssetId.get(component.asset_id) ?? component.asset_id,
        weightBps: component.weight_bps,
      })),
    ),
  }

  return { bucket, pageConfig: rowToPageConfig(row) }
}

export async function createBucket(args: {
  id: string
  ownerAccountId: string
  name: string
  description: string
  riskTag: string
  benchmarkIds: Array<string>
  components: Array<{ assetId: string; weightBps: number }>
}): Promise<{
  bucket: Bucket
  pageConfig: BucketPageConfig
  investmentId: string
}> {
  const canonicalAssetIds = await canonicalizeBucketComponentAssetIds(
    args.components.map((component) => component.assetId),
  )
  const canonicalComponents = args.components.map((component, idx) => ({
    assetId: canonicalAssetIds[idx] ?? component.assetId,
    weightBps: component.weightBps,
  }))

  const bucket: Bucket = {
    id: args.id,
    name: args.name,
    description: args.description,
    riskTag: args.riskTag,
    benchmarkIds: args.benchmarkIds,
    components: canonicalComponents,
  }

  const db = getAppDb()
  const now = new Date().toISOString()
  const investmentId = randomUUID()

  await db.transaction().execute(async (trx) => {
    // Keep FK integrity even if the caller hasn't gone through authRouter.login.
    await trx
      .insertInto('users')
      .values({ id: args.ownerAccountId, last_seen_at: now })
      .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: now }))
      .execute()

    await trx
      .insertInto('buckets')
      .values({
        id: args.id,
        owner_account_id: args.ownerAccountId,
        created_at: now,
        updated_at: now,
      })
      .execute()

    await trx
      .insertInto('bucket_versions')
      .values({
        bucket_id: args.id,
        version: 1,
        name: args.name,
        description: args.description,
        risk_tag: args.riskTag,
        compare_days: DEFAULT_PAGE_CONFIG.compareDays,
        default_funding_token_id: null,
        default_spend_amount: DEFAULT_PAGE_CONFIG.defaultSpendAmount,
        default_slippage_bps: DEFAULT_PAGE_CONFIG.defaultSlippageBps,
        created_at: now,
        updated_at: now,
      })
      .execute()

    await trx
      .insertInto('bucket_version_components')
      .values(
        canonicalComponents.map((c, idx) => ({
          bucket_id: args.id,
          version: 1,
          asset_id: c.assetId,
          weight_bps: c.weightBps,
          sort_order: idx,
        })),
      )
      .execute()

    if (args.benchmarkIds.length > 0) {
      await trx
        .insertInto('bucket_version_benchmarks')
        .values(
          args.benchmarkIds.map((id, idx) => ({
            bucket_id: args.id,
            version: 1,
            benchmark_id: id,
            sort_order: idx,
          })),
        )
        .execute()
    }

    await trx
      .insertInto('investments')
      .values({
        id: investmentId,
        intents_account_id: args.ownerAccountId,
        bucket_id: args.id,
        bucket_version: 1,
        status: 'OPEN',
        created_at: now,
        updated_at: now,
      })
      .execute()
  })

  return {
    bucket,
    pageConfig: DEFAULT_PAGE_CONFIG,
    investmentId,
  }
}
