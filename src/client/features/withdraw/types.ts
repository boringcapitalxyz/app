import type { WalletSigningRequest } from '@/client/integrations/wallet/shared/signingRequests'

export type WithdrawPreview = {
  correlationId: string
  signature: string
  deadline: string
  depositAddress?: string
  depositMemo?: string
  amountIn: string
  amountInFormatted: string
  amountOut: string
  amountOutFormatted: string
  minAmountOut: string
  timeEstimateSec: number
  originAssetId: string
  destinationAssetId: string
  destinationChain?: string
  executionMode?: 'ONECLICK' | 'NEAR_DIRECT'
  feeAmount?: string
  feeAmountFormatted?: string
  quoteRequest: Record<string, unknown>
}

export type WithdrawPrepareResult = {
  preview: WithdrawPreview
  signingRequests: Array<WalletSigningRequest>
  quoteHashes: Array<string>
  statusKey: {
    depositAddress: string
    depositMemo?: string
  } | null
}

export type WithdrawStatus = {
  status: string
  updatedAt: string
  swapDetails?: unknown
}
