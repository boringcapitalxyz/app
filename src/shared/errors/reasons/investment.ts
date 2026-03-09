export const INVESTMENT_REASONS = [
  'NOT_FOUND',
  'OWNER_MISMATCH',
  'STATE_OPEN_REQUIRED',
  'STATE_RUNNING_REQUIRED',
  'STATE_NOT_CLOSABLE',
  'STATE_CHANGED',
] as const

export type InvestmentReason = (typeof INVESTMENT_REASONS)[number]
