import { BUCKET_COMPONENT_TOKEN_OPTIONS } from '@/shared/domain/bucketComponentTokens'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { isOneClickConfigured } from '@/server/utils/oneclick'

const ONECLICK_ASSET_PREFIX = '1cs_v1:'
const ONECLICK_NEAR_NEP141_PREFIX = '1cs_v1:near:nep141:'
const CANONICAL_BUCKET_COMPONENT_ASSET_ID_BY_ASSET_ID = new Map<string, string>(
  [
    [
      'nep245:v2_1.omni.hot.tg:56_SZzgw3HSudhZcTwPWUTi2RJB19t',
      'nep141:wrap.near',
    ],
  ],
)

const CANONICAL_BUCKET_COMPONENT_ID_BY_SYMBOL = (() => {
  const idsBySymbol = new Map<string, Set<string>>()

  for (const option of BUCKET_COMPONENT_TOKEN_OPTIONS) {
    const symbol = option.symbol.trim().toUpperCase()
    if (!symbol) continue
    const existing = idsBySymbol.get(symbol) ?? new Set<string>()
    existing.add(option.id)
    idsBySymbol.set(symbol, existing)
  }

  const out = new Map<string, string>()
  for (const [symbol, ids] of idsBySymbol) {
    if (ids.size !== 1) continue
    const only = ids.values().next().value
    if (typeof only !== 'string') continue
    out.set(symbol, only)
  }

  return out
})()

export function canonicalizeNearNep141AssetId(assetId: string): string {
  if (!assetId.startsWith(ONECLICK_NEAR_NEP141_PREFIX)) return assetId
  return `nep141:${assetId.slice(ONECLICK_NEAR_NEP141_PREFIX.length)}`
}

function canonicalizeDeterministicAssetId(assetId: string): string {
  return (
    CANONICAL_BUCKET_COMPONENT_ASSET_ID_BY_ASSET_ID.get(assetId) ??
    canonicalizeNearNep141AssetId(assetId)
  )
}

export function isOneClickAliasAssetId(assetId: string): boolean {
  return assetId.startsWith(ONECLICK_ASSET_PREFIX)
}

export async function getCanonicalBucketComponentAssetIdMap(
  assetIds: Array<string>,
): Promise<Map<string, string>> {
  const uniqueAssetIds = Array.from(
    new Set(assetIds.map((id) => id.trim()).filter(Boolean)),
  )
  const canonicalByAssetId = new Map<string, string>()
  const unresolvedOneClickIds: Array<string> = []

  for (const assetId of uniqueAssetIds) {
    const canonical = canonicalizeDeterministicAssetId(assetId)
    canonicalByAssetId.set(assetId, canonical)
    if (isOneClickAliasAssetId(canonical)) {
      unresolvedOneClickIds.push(assetId)
    }
  }

  if (unresolvedOneClickIds.length === 0 || !isOneClickConfigured()) {
    return canonicalByAssetId
  }

  try {
    const oneClickTokens = await getOneClickTokenList()
    const oneClickTokenById = new Map(
      oneClickTokens.map((token) => [token.assetId, token] as const),
    )

    for (const unresolvedId of unresolvedOneClickIds) {
      const token = oneClickTokenById.get(unresolvedId)
      if (!token) continue
      const symbol = token.symbol.trim().toUpperCase()
      if (!symbol) continue
      const canonical = CANONICAL_BUCKET_COMPONENT_ID_BY_SYMBOL.get(symbol)
      if (!canonical) continue
      canonicalByAssetId.set(unresolvedId, canonical)
    }
  } catch {
    // Best-effort mapping only. Callers still get deterministic near aliases.
  }

  return canonicalByAssetId
}

export async function canonicalizeBucketComponentAssetIds(
  assetIds: Array<string>,
): Promise<Array<string>> {
  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(assetIds)
  return assetIds.map((assetId) => {
    const trimmed = assetId.trim()
    if (!trimmed) return assetId
    return (
      canonicalByAssetId.get(trimmed) ??
      canonicalizeDeterministicAssetId(trimmed)
    )
  })
}

type WeightedAssetComponent = {
  assetId: string
  weightBps: number
}

export async function canonicalizeWeightedAssetComponents<
  T extends WeightedAssetComponent,
>(components: Array<T>): Promise<Array<T>> {
  if (components.length === 0) return []

  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    components.map((component) => component.assetId),
  )

  return components.map((component) => ({
    ...component,
    assetId:
      canonicalByAssetId.get(component.assetId) ??
      canonicalizeDeterministicAssetId(component.assetId),
  }))
}

export function mergeDuplicateWeightedAssetComponents<
  T extends WeightedAssetComponent,
>(components: Array<T>): Array<T> {
  const out: Array<T> = []
  const indexByAssetId = new Map<string, number>()

  for (const component of components) {
    const existingIdx = indexByAssetId.get(component.assetId)
    if (existingIdx === undefined) {
      indexByAssetId.set(component.assetId, out.length)
      out.push({ ...component })
      continue
    }

    const existing = out[existingIdx]
    existing.weightBps += component.weightBps
  }

  return out
}
