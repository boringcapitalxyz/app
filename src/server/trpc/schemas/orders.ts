import { z } from 'zod'

export const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

export const BaseUnitAmountSchema = z
  .string()
  .regex(/^\d+$/, 'Expected an integer string')
  .refine((v) => BigInt(v) > 0n, 'Amount must be > 0')

export const FundingAllocationSchema = z.object({
  fundingTokenId: z.string().min(1),
  amountBase: BaseUnitAmountSchema,
})

export const FundingSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('SINGLE'),
    fundingTokenId: z.string().min(1),
  }),
  z.object({
    mode: z.literal('MULTI'),
    allocations: z.array(FundingAllocationSchema).min(1).max(12),
  }),
])

export const UserChainTypeSchema = z.enum(['evm', 'solana', 'near', 'webauthn'])

export const DepositTypeSchema = z.enum(['INTENTS', 'ORIGIN_CHAIN'])

export const OrderPreviewInvestInputSchema = z.object({
  bucketId: z.string().min(1),
  investmentId: z.string().min(1).optional(),
  components: z
    .array(
      z.object({
        assetId: z.string().min(1),
        weightBps: z.number().int().min(1).max(10_000),
      }),
    )
    .min(1)
    .optional(),
  funding: FundingSchema,
  spendAmount: AmountSchema,
  slippageBps: z.number().int().min(0).max(2_000).default(50),
  intentsAccountId: z.string().min(1),
  depositType: DepositTypeSchema.default('INTENTS'),
})

export const OrderPrepareInvestInputSchema = z.object({
  investmentId: z.string().min(1),
  funding: FundingSchema,
  spendAmount: AmountSchema,
  slippageBps: z.number().int().min(0).max(2_000).default(50),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
})

export const OrderPrepareExitInputSchema = z.object({
  investmentId: z.string().min(1),
  exitToTokenId: z.string().min(1),
  slippageBps: z.number().int().min(0).max(2_000).default(50),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
})

export const OrderPreviewExitInputSchema = z.object({
  investmentId: z.string().min(1),
  exitToTokenId: z.string().min(1),
  slippageBps: z.number().int().min(0).max(2_000).default(50),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
})

export const OrderPreviewInputSchema = z.discriminatedUnion('kind', [
  OrderPreviewInvestInputSchema.extend({
    kind: z.literal('INVEST'),
  }),
  OrderPreviewExitInputSchema.extend({
    kind: z.literal('EXIT'),
  }),
])

export const OrderFinalizePreparedInputSchema = z.object({
  draftExecutionId: z.string().uuid(),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
  publishIntentHashes: z.array(z.string().min(1)).optional(),
  signedMessagesHash: z.string().min(1).optional(),
})

export const OrderCancelPreparedInputSchema = z.object({
  draftExecutionId: z.string().uuid(),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
})

// Deprecated aliases kept temporarily to avoid wide churn.
export const OrderConfirmInputSchema = OrderPrepareInvestInputSchema
export const OrderExitInvestmentInputSchema = OrderPrepareExitInputSchema

export const OrderCloseOpenInvestmentInputSchema = z.object({
  investmentId: z.string().min(1),
  userAddress: z.string().min(1),
  userChainType: UserChainTypeSchema,
})

export const OrderSubmitDepositTxInputSchema = z.object({
  orderId: z.string().min(1),
  txHash: z.string().min(1),
})

export const OrderPollStatusInputSchema = z.object({
  orderId: z.string().min(1),
})
