export const MARKET_DATA_REASONS = [
  'RATE_LIMITED',
  'NO_DATA',
  'NO_MAPPING',
  'INVALID_BUCKET_WEIGHTS',
  'NO_OVERLAP',
  'UPSTREAM_UNAVAILABLE',
  'INVALID_BASE_PRICE',
] as const

export type MarketDataReason = (typeof MARKET_DATA_REASONS)[number]
