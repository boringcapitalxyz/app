import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'

export type BucketComponentMarketStats = {
  priceUsd?: number
  change24hUsd?: number
  change1hPct?: number
  change24hPct?: number
  change7dPct?: number
}

export type BucketComponentMarketStatsSnapshot = {
  asOf: Date
  statsByAssetId: Map<string, BucketComponentMarketStats>
}

export async function getBucketComponentMarketStatsSnapshotByAssetId(
  assetIds: Array<string>,
): Promise<BucketComponentMarketStatsSnapshot> {
  const uniqueAssetIds = Array.from(
    new Set(assetIds.map((id) => id.trim()).filter(Boolean)),
  )
  if (uniqueAssetIds.length === 0) {
    return {
      asOf: new Date(),
      statsByAssetId: new Map(),
    }
  }

  const markSnapshot = await getMarkPriceSnapshotByAssetId({
    assetIds: uniqueAssetIds,
    includeChange: true,
  })

  const statsByAssetId = new Map<string, BucketComponentMarketStats>()
  for (const assetId of uniqueAssetIds) {
    const price = markSnapshot.pricesByAssetId[assetId]
    if (!price) continue

    statsByAssetId.set(assetId, {
      priceUsd: price.priceUsd,
      change1hPct: price.change1hPct,
      change24hPct: price.change24hPct,
      change7dPct: price.change7dPct,
    })
  }

  return {
    asOf: markSnapshot.asOf,
    statsByAssetId,
  }
}

export async function getBucketComponentMarketStatsByAssetId(
  assetIds: Array<string>,
): Promise<Map<string, BucketComponentMarketStats>> {
  const snapshot =
    await getBucketComponentMarketStatsSnapshotByAssetId(assetIds)
  return snapshot.statsByAssetId
}
