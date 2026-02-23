import type { QuotePreview } from '@/shared/domain/types'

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

export interface PrepareInvestInput extends ConfirmOrderInput {}

export interface PrepareExitInput extends ExitInvestmentInput {}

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

export type PreparedOrderKind = 'INVEST' | 'EXIT'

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
  userAddress: string
  userChainType: UserChainType
  publishIntentHashes?: Array<string>
  signedMessagesHash?: string
}

export interface SubmitDepositTxInput {
  orderId: string
  txHash: string
}

export interface PollOrderStatusInput {
  orderId: string
}
