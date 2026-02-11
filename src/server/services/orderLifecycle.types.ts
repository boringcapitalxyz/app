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
  basketId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  intentsAccountId: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
}

export interface ConfirmOrderInput {
  basketId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export interface ExitInvestmentInput {
  orderId: string
  exitToTokenId: string
  slippageBps: number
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
