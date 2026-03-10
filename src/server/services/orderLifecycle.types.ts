import type { QuotePreview } from '@/shared/domain/types'

export type UserChainType = 'evm' | 'solana' | 'near' | 'webauthn'

export interface AuthenticatedOrderUser {
  intentsAccountId: string
  userChainType: UserChainType
}

export type FundingInput =
  | {
      mode: 'SINGLE'
      fundingTokenId: string
    }
  | {
      mode: 'MULTI'
      allocations: Array<{
        fundingTokenId: string
        amountBase: string
      }>
    }

export interface PreviewInvestInput {
  bucketId: string
  investmentId?: string
  components?: Array<{ assetId: string; weightBps: number }>
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  intentsAccountId: string
}
export type PreviewOrderInput = PreviewInvestInput

export interface ConfirmOrderInput {
  investmentId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
}

export interface ExitInvestmentInput {
  investmentId: string
  exitToTokenId: string
  slippageBps: number
}

export interface PreviewExitInput extends ExitInvestmentInput {
  userAddress: string
  userChainType: UserChainType
}

export interface CloseOpenInvestmentInput {
  investmentId: string
}

export interface PrepareInvestInput extends ConfirmOrderInput {}

export interface PrepareExitInput extends ExitInvestmentInput {}

export interface PreviewRebalanceInput {
  investmentId: string
  slippageBps: number
}

export interface PrepareRebalanceInput extends PreviewRebalanceInput {}

export type PreviewInput =
  | ({ kind: 'INVEST' } & PreviewInvestInput)
  | ({ kind: 'EXIT' } & PreviewExitInput)

export type ExitPreviewSkippedLegReason = 'TOO_SMALL_OR_UNROUTABLE'

export interface ExitPreviewLegSummary {
  assetId: string
  symbol?: string
  icon?: string
  amountBase: string
  weightBps: number
}

export interface ExitPreviewSkippedLeg extends ExitPreviewLegSummary {
  reason: ExitPreviewSkippedLegReason
}

export interface ExitPreviewResult {
  quotePreview: QuotePreview
  includedLegs: Array<ExitPreviewLegSummary>
  skippedLegs: Array<ExitPreviewSkippedLeg>
  skippedLegCount: number
}

export interface InvestPreviewResult {
  kind: 'INVEST'
  quotePreview: QuotePreview
}

export interface ExitPreviewResponse extends ExitPreviewResult {
  kind: 'EXIT'
}

export type PreviewResult = InvestPreviewResult | ExitPreviewResponse

export type RebalancePreviewSkippedLegReason =
  | 'DUST'
  | 'MISSING_MARK_PRICE'
  | 'NO_OVERWEIGHT'
  | 'NO_UNDERWEIGHT'
  | 'LEG_LIMIT'
  | 'UNROUTABLE'

export interface RebalancePreviewAssetSummary {
  assetId: string
  symbol: string
  icon?: string
  decimals: number
  amountBase: string
  amountFormatted: string
  markPriceUsd?: number
  currentValueUsd: number
  currentWeightBps: number
  targetWeightBps: number
  targetValueUsd: number
  driftUsd: number
}

export interface RebalancePreviewLeg {
  originAssetId: string
  originSymbol: string
  originIcon?: string
  destinationAssetId: string
  destinationSymbol: string
  destinationIcon?: string
  amountInBase: string
  amountInFormatted: string
  targetWeightBps: number
  plannedValueUsd: number
}

export interface RebalancePreviewSkippedLeg {
  originAssetId?: string
  originSymbol?: string
  destinationAssetId?: string
  destinationSymbol?: string
  amountInBase?: string
  plannedValueUsd?: number
  reason: RebalancePreviewSkippedLegReason
  message: string
}

export interface RebalancePreviewResult {
  kind: 'REBALANCE'
  quotePreview: QuotePreview | null
  assets: Array<RebalancePreviewAssetSummary>
  proposedLegs: Array<RebalancePreviewLeg>
  skippedLegs: Array<RebalancePreviewSkippedLeg>
  skippedLegCount: number
  totalPortfolioValueUsd: number
  totalDriftUsd: number
  totalDriftAddressedUsd: number
  residualDriftUsd: number
  message?: string
}

export type OrderSigningRequest =
  | {
      legIndex: number
      messageType: 'ERC191'
      message: string
    }
  | {
      legIndex: number
      messageType: 'SOLANA'
      message: string
    }
  | {
      legIndex: number
      messageType: 'NEP413'
      message: string
      recipient: string
      nonce: string
    }
  | {
      legIndex: number
      messageType: 'WEBAUTHN'
      message: string
      challenge: string
      payload: string
    }

export type PreparedOrderKind = 'INVEST' | 'EXIT' | 'REBALANCE'

export interface PreparedOrderDraft {
  draftExecutionId: string
  signingRequests: Array<OrderSigningRequest>
  quotePreview: QuotePreview
  draftMeta: {
    kind: PreparedOrderKind
    investmentId: string
    intentsAccountId: string
  }
  expiresAt: string
}

export interface FinalizePreparedOrderInput {
  draftExecutionId: string
}

export interface CancelPreparedOrderInput {
  draftExecutionId: string
}

export interface CancelPreparedOrderResult {
  released: boolean
  reason: 'released' | 'already_finalized' | 'not_found_or_expired'
}

export interface SubmitDepositTxInput {
  orderId: string
  txHash: string
}

export interface GetPersistedOrderSnapshotInput {
  orderId: string
}
