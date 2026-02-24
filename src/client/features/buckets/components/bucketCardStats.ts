import type { Bucket } from '@/shared/domain/types'
import { formatTokenUsdPrice } from '@/client/ui/lib/formatTokenUsdPrice'
import { formatNumber } from '@/shared/format'

export function formatBucketUsdCell(value: number | undefined): string {
  return formatTokenUsdPrice(value)
}

export function formatBucketPctCell(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-'
  if (value > 0) return `↑${formatNumber(value, 2)}%`
  if (value < 0) return `↓${formatNumber(Math.abs(value), 2)}%`
  return `→${formatNumber(0, 2)}%`
}

export function bucketPctToneClass(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'text-muted'
  if (value > 0) return 'text-emerald-700'
  if (value < 0) return 'text-red-700'
  return 'text-muted'
}

export function weightedBucketMetric(
  components: Bucket['components'],
  valueOf: (component: Bucket['components'][number]) => number | undefined,
): number | undefined {
  let weightedSum = 0
  let weightSum = 0

  for (const component of components) {
    const value = valueOf(component)
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    if (!Number.isFinite(component.weightBps) || component.weightBps <= 0) {
      continue
    }
    weightedSum += value * component.weightBps
    weightSum += component.weightBps
  }

  if (weightSum <= 0) return undefined
  return weightedSum / weightSum
}
