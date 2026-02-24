import pg from 'pg'

import { getCanonicalBucketComponentAssetIdMap } from '../../src/server/services/componentAssetCanonicalization'
import { getAppDatabaseUrl, loadDotenv } from './env'

const { Client } = pg

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function remapComponentsSnapshot(args: {
  snapshot: unknown
  replacementByAssetId: Map<string, string>
}): {
  changed: boolean
  next: unknown
} {
  const decoded = parseJsonValue(args.snapshot)
  if (!Array.isArray(decoded)) return { changed: false, next: decoded }

  let changed = false
  const next = decoded.map((entry) => {
    if (!isRecord(entry)) return entry
    const assetId = entry.assetId
    if (typeof assetId !== 'string') return entry

    const replacement = args.replacementByAssetId.get(assetId)
    if (!replacement || replacement === assetId) return entry

    changed = true
    return { ...entry, assetId: replacement }
  })

  return { changed, next }
}

loadDotenv()

async function main() {
  const shouldApply = process.argv.includes('--apply')
  const dbUrl = getAppDatabaseUrl()
  const client = new Client({
    connectionString: dbUrl,
    application_name: 'bucket::backfill-canonical-component-asset-ids',
  })

  console.log(`Mode: ${shouldApply ? 'APPLY' : 'DRY_RUN'}`)
  console.log('Connecting to DB…')
  await client.connect()

  try {
    const legacyIdsFromTables = await client.query<{ asset_id: string }>(`
      SELECT DISTINCT asset_id
      FROM (
        SELECT asset_id AS asset_id
        FROM bucket_version_components
        WHERE asset_id LIKE '1cs_v1:%'

        UNION

        SELECT quote_asset_id AS asset_id
        FROM bucket_order_legs
        WHERE quote_asset_id LIKE '1cs_v1:%'

        UNION

        SELECT destination_asset_id AS asset_id
        FROM bucket_order_legs
        WHERE destination_asset_id LIKE '1cs_v1:%'

        UNION

        SELECT origin_asset_id AS asset_id
        FROM bucket_order_legs
        WHERE origin_asset_id LIKE '1cs_v1:%'
      ) AS ids
      ORDER BY asset_id ASC
    `)

    const investmentRows = await client.query<{
      id: string
      components_snapshot: unknown
    }>(`
      SELECT id, components_snapshot
      FROM investments
      WHERE components_snapshot IS NOT NULL
    `)

    const candidateAssetIds = new Set(
      legacyIdsFromTables.rows.map((row) => row.asset_id),
    )

    for (const row of investmentRows.rows) {
      const decoded = parseJsonValue(row.components_snapshot)
      if (!Array.isArray(decoded)) continue

      for (const entry of decoded) {
        if (!isRecord(entry)) continue
        const assetId = entry.assetId
        if (typeof assetId !== 'string') continue
        if (!assetId.startsWith('1cs_v1:')) continue
        candidateAssetIds.add(assetId)
      }
    }

    const candidateList = Array.from(candidateAssetIds).sort((a, b) =>
      a.localeCompare(b),
    )
    if (candidateList.length === 0) {
      console.log('No legacy 1cs asset IDs found. Nothing to do.')
      return
    }

    const canonicalByAssetId =
      await getCanonicalBucketComponentAssetIdMap(candidateList)
    const replacementByAssetId = new Map<string, string>()

    for (const legacyId of candidateList) {
      const canonical = canonicalByAssetId.get(legacyId) ?? legacyId
      if (canonical === legacyId) continue
      replacementByAssetId.set(legacyId, canonical)
    }

    const unresolved = candidateList.filter(
      (assetId) => !replacementByAssetId.has(assetId),
    )

    console.log(
      `Found ${candidateList.length} legacy IDs, resolvable: ${replacementByAssetId.size}, unresolved: ${unresolved.length}.`,
    )

    if (replacementByAssetId.size > 0) {
      console.log('Planned replacements:')
      for (const [from, to] of replacementByAssetId.entries()) {
        console.log(`  ${from} -> ${to}`)
      }
    }
    if (unresolved.length > 0) {
      console.log('Unresolved legacy IDs:')
      for (const id of unresolved) {
        console.log(`  ${id}`)
      }
    }

    if (!shouldApply) {
      console.log('Dry run complete. Re-run with `--apply` to write changes.')
      return
    }

    if (replacementByAssetId.size === 0) {
      console.log('No resolvable replacements to apply.')
      return
    }

    await client.query('BEGIN')

    let updatedBucketComponents = 0
    let updatedOrderLegQuoteAssetIds = 0
    let updatedOrderLegDestinationAssetIds = 0
    let updatedOrderLegOriginAssetIds = 0
    let updatedInvestmentSnapshots = 0

    for (const [from, to] of replacementByAssetId.entries()) {
      const bucketRes = await client.query(
        `
          UPDATE bucket_version_components
          SET asset_id = $2
          WHERE asset_id = $1
        `,
        [from, to],
      )
      updatedBucketComponents += bucketRes.rowCount ?? 0

      const quoteRes = await client.query(
        `
          UPDATE bucket_order_legs
          SET quote_asset_id = $2
          WHERE quote_asset_id = $1
        `,
        [from, to],
      )
      updatedOrderLegQuoteAssetIds += quoteRes.rowCount ?? 0

      const destinationRes = await client.query(
        `
          UPDATE bucket_order_legs
          SET destination_asset_id = $2
          WHERE destination_asset_id = $1
        `,
        [from, to],
      )
      updatedOrderLegDestinationAssetIds += destinationRes.rowCount ?? 0

      const originRes = await client.query(
        `
          UPDATE bucket_order_legs
          SET origin_asset_id = $2
          WHERE origin_asset_id = $1
        `,
        [from, to],
      )
      updatedOrderLegOriginAssetIds += originRes.rowCount ?? 0
    }

    const dedupeResult = await client.query<{
      updated_count: number
      deleted_count: number
    }>(`
      WITH grouped AS (
        SELECT
          bucket_id,
          version,
          asset_id,
          MIN(sort_order) AS keep_sort_order,
          SUM(weight_bps)::int AS total_weight_bps
        FROM bucket_version_components
        GROUP BY bucket_id, version, asset_id
      ),
      updated AS (
        UPDATE bucket_version_components AS c
        SET weight_bps = g.total_weight_bps
        FROM grouped AS g
        WHERE c.bucket_id = g.bucket_id
          AND c.version = g.version
          AND c.asset_id = g.asset_id
          AND c.sort_order = g.keep_sort_order
        RETURNING 1
      ),
      deleted AS (
        DELETE FROM bucket_version_components AS c
        USING grouped AS g
        WHERE c.bucket_id = g.bucket_id
          AND c.version = g.version
          AND c.asset_id = g.asset_id
          AND c.sort_order <> g.keep_sort_order
        RETURNING 1
      )
      SELECT
        (SELECT COUNT(*)::int FROM updated) AS updated_count,
        (SELECT COUNT(*)::int FROM deleted) AS deleted_count
    `)

    for (const row of investmentRows.rows) {
      const remapped = remapComponentsSnapshot({
        snapshot: row.components_snapshot,
        replacementByAssetId,
      })
      if (!remapped.changed) continue

      await client.query(
        `
          UPDATE investments
          SET components_snapshot = $2::jsonb
          WHERE id = $1
        `,
        [row.id, JSON.stringify(remapped.next)],
      )
      updatedInvestmentSnapshots += 1
    }

    await client.query('COMMIT')

    const dedupeRow = dedupeResult.rows[0]

    console.log('Backfill complete:')
    console.log(
      `  bucket_version_components updated: ${updatedBucketComponents}`,
    )
    console.log(
      `  bucket_version_components dedup updated: ${dedupeRow.updated_count}`,
    )
    console.log(
      `  bucket_version_components dedup deleted: ${dedupeRow.deleted_count}`,
    )
    console.log(
      `  bucket_order_legs.quote_asset_id updated: ${updatedOrderLegQuoteAssetIds}`,
    )
    console.log(
      `  bucket_order_legs.destination_asset_id updated: ${updatedOrderLegDestinationAssetIds}`,
    )
    console.log(
      `  bucket_order_legs.origin_asset_id updated: ${updatedOrderLegOriginAssetIds}`,
    )
    console.log(
      `  investments.components_snapshot updated: ${updatedInvestmentSnapshots}`,
    )
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    await client.end()
  }
}

await main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
