import type { Bucket } from '@/shared/domain/types'

export const PINNED_BUCKET_ORDER = [
  'left-curve',
  'most-traded',
  'trinity-bucket',
  'cypherpunk',
  'tokenized-communities',
] as const

const PINNED_BUCKET_INDEX_BY_ID: ReadonlyMap<string, number> = new Map(
  PINNED_BUCKET_ORDER.map((id, idx): [string, number] => [id, idx]),
)

function compareBucketNames(a: Bucket, b: Bucket): number {
  const nameDiff = a.name.localeCompare(b.name, undefined, {
    sensitivity: 'base',
  })
  if (nameDiff !== 0) return nameDiff
  return a.id.localeCompare(b.id)
}

export function sortBucketsForDisplay(buckets: Array<Bucket>): Array<Bucket> {
  return [...buckets].sort((a, b) => {
    const aPinnedIndex = PINNED_BUCKET_INDEX_BY_ID.get(a.id)
    const bPinnedIndex = PINNED_BUCKET_INDEX_BY_ID.get(b.id)
    const aPinned = aPinnedIndex !== undefined
    const bPinned = bPinnedIndex !== undefined

    if (aPinned && bPinned) return aPinnedIndex - bPinnedIndex
    if (aPinned) return -1
    if (bPinned) return 1

    return compareBucketNames(a, b)
  })
}
