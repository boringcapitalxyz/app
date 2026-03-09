export const DEPOSIT_REASONS = ['TRANSFER_ASSET_UNSUPPORTED'] as const

export type DepositReason = (typeof DEPOSIT_REASONS)[number]
