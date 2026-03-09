import { TOTAL_WEIGHT_BPS } from '../bucketWeights'
import type { BucketComponent } from './types'
import type { PublicAppError } from '@/shared/errors'
import {
  createClientAppError,
  createClientFieldError,
  createClientValidationAppError,
} from '@/client/integrations/trpc/appError'

export const MAX_BUCKET_COMPONENTS = 32

function createBucketNameRequiredError(): PublicAppError {
  return createClientValidationAppError({
    reason: 'FIELD_REQUIRED',
    fieldErrors: [
      createClientFieldError({
        field: 'name',
        reason: 'FIELD_REQUIRED',
        message: 'Required',
      }),
    ],
  })
}

function createBucketNameInvalidError(): PublicAppError {
  return createClientValidationAppError({
    reason: 'FIELD_INVALID',
    userMessage: 'Enter a valid bucket name.',
    fieldErrors: [
      createClientFieldError({
        field: 'name',
        reason: 'FIELD_INVALID',
        message: 'Enter a valid bucket name.',
      }),
    ],
  })
}

function createComponentsValidationError(args: {
  reason: 'FIELD_REQUIRED' | 'FIELD_INVALID'
  message: string
}): PublicAppError {
  return createClientValidationAppError({
    reason: args.reason,
    userMessage: args.message,
    fieldErrors: [
      createClientFieldError({
        field: 'components',
        reason: args.reason,
        message: args.message,
      }),
    ],
  })
}

export function required(value: string): PublicAppError | undefined {
  return value.trim() ? undefined : createBucketNameRequiredError()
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
): PublicAppError | null {
  if (components.length === 0) {
    return createComponentsValidationError({
      reason: 'FIELD_REQUIRED',
      message: 'Add at least 1 component token.',
    })
  }
  if (components.length > MAX_BUCKET_COMPONENTS) {
    return createComponentsValidationError({
      reason: 'FIELD_INVALID',
      message: 'Too many components (max 32).',
    })
  }

  const totalWeightBps = components.reduce((sum, c) => sum + c.weightBps, 0)
  if (totalWeightBps !== TOTAL_WEIGHT_BPS) {
    return createComponentsValidationError({
      reason: 'FIELD_INVALID',
      message: 'Weights must sum to 100%.',
    })
  }

  const uniqueComponents = new Set(components.map((c) => c.assetId))
  if (uniqueComponents.size !== components.length) {
    return createComponentsValidationError({
      reason: 'FIELD_INVALID',
      message: 'Duplicate component token.',
    })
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
    throw createBucketNameInvalidError()
  }

  const componentsError = getComponentsValidationError(components)
  if (componentsError) throw componentsError

  if (!hasSession) {
    throw createClientAppError({
      domain: 'AUTH',
      reason: 'LOGIN_REQUIRED',
      userMessage: 'Sign in to create a bucket.',
    })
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
