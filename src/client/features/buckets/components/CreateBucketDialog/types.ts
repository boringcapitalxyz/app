import type { Bucket } from '@/shared/domain/types'

export type BucketComponentTokenOption = {
  id: string
  symbol: string
  blockchain: string
  icon?: string
  volume24hUsd?: number
}

export type BucketComponent = Bucket['components'][number]

export type GroupedBucketComponentTokenRow = BucketComponentTokenOption & {
  chainAbbr: string
  chainIconSrc: string | null
}

export type GroupedBucketComponentTokenOption = {
  tokenKey: string
  symbol: string
  icon?: string
  preferredToken: GroupedBucketComponentTokenRow
}
