export type UserChainType = 'evm' | 'solana' | 'near' | 'webauthn'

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

export interface PreviewOrderInput {
  bucketId: string
  investmentId?: string
  components?: Array<{ assetId: string; weightBps: number }>
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  intentsAccountId: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
}

export interface ConfirmOrderInput {
  investmentId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export interface ExitInvestmentInput {
  investmentId: string
  exitToTokenId: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export interface CloseOpenInvestmentInput {
  investmentId: string
  userAddress: string
  userChainType: UserChainType
}

export interface SubmitDepositTxInput {
  orderId: string
  txHash: string
}

export interface PollOrderStatusInput {
  orderId: string
}
