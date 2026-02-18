import { TOTAL_WEIGHT_BPS } from '../bucketWeights'
import type { BucketComponent } from './types'

export const MAX_BUCKET_COMPONENTS = 32

export function required(value: string): string | undefined {
  return value.trim() ? undefined : 'Required'
}

export function slugifyBucketId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 64)
}

export function getComponentsValidationError(
  components: Array<BucketComponent>,
): string | null {
  if (components.length === 0) return 'Add at least 1 component token.'
  if (components.length > MAX_BUCKET_COMPONENTS) {
    return 'Too many components (max 32).'
  }

  const totalWeightBps = components.reduce((sum, c) => sum + c.weightBps, 0)
  if (totalWeightBps !== TOTAL_WEIGHT_BPS) return 'Weights must sum to 100%.'

  const uniqueComponents = new Set(components.map((c) => c.assetId))
  if (uniqueComponents.size !== components.length) {
    return 'Duplicate component token.'
  }

  return null
}

export function assertCanSubmitCreateBucket({
  components,
  hasSession,
  name,
}: {
  components: Array<BucketComponent>
  hasSession: boolean
  name: string
}): {
  bucketId: string
  components: Array<{ assetId: string; weightBps: number }>
  name: string
} {
  const bucketId = slugifyBucketId(name)
  if (!bucketId) {
    throw new Error('Invalid bucket name (cannot derive id).')
  }

  const componentsError = getComponentsValidationError(components)
  if (componentsError) throw new Error(componentsError)

  if (!hasSession) {
    throw new Error('Login required to create a bucket.')
  }

  return {
    bucketId,
    components: components.map((c) => ({
      assetId: c.assetId,
      weightBps: c.weightBps,
    })),
    name: name.trim(),
  }
}
