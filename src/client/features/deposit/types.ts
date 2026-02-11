export type DepositToken = {
  id: string
  symbol: string
  decimals: number
  blockchain: string
  priceUsd?: number
  contractAddress?: string | null
  icon?: string
  transferAssetId?: string
}

export type DepositType = 'INTENTS' | 'ORIGIN_CHAIN'

export type DepositQuote = {
  isLive: boolean
  correlationId: string
  signature: string
  depositType: DepositType
  originAssetId: string
  destinationAssetId: string
  intentsAccountId: string
  refundTo: string
  refundType: string
  depositAddress: string
  depositMemo?: string
  deadline: string
  minAmountIn: string
  minAmountInFormatted: string
  amountIn: string
  amountInFormatted: string
  amountOut: string
  amountOutFormatted: string
  minAmountOut: string
  timeEstimateSec?: number
}

export type DepositStatus = { status: string; updatedAt: string }
