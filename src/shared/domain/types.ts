import { z } from 'zod'

function optionalNonEmptyString() {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    return trimmed.length ? trimmed : undefined
  }, z.string().min(1).optional())
}

function optionalFiniteNumber() {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    if (!trimmed.length) return undefined
    const num = Number(trimmed)
    return Number.isFinite(num) ? num : v
  }, z.number().finite().optional())
}

function optionalArray<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    return v
  }, z.array(schema).optional())
}

export const TokenSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
  decimals: z.number().int().nonnegative(),
  icon: z.string().min(1).optional(),
})
export type Token = z.infer<typeof TokenSchema>

export const TokenDisplaySchema = z.object({
  symbol: z.string().min(1),
  icon: z.string().min(1).optional(),
})
export type TokenDisplay = z.infer<typeof TokenDisplaySchema>

export const BucketComponentSchema = z.object({
  assetId: z.string().min(1),
  weightBps: z.number().int().min(1).max(10_000),
  token: TokenDisplaySchema.optional(),
  priceUsd: z.number().finite().optional(),
  change24hUsd: z.number().finite().optional(),
  change1hPct: z.number().finite().optional(),
  change24hPct: z.number().finite().optional(),
  change7dPct: z.number().finite().optional(),
})
export type BucketComponent = z.infer<typeof BucketComponentSchema>

export const BucketSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  riskTag: z.string().min(1),
  benchmarkIds: z.array(z.string().min(1)),
  components: z.array(BucketComponentSchema).min(1),
  priceAsOf: z.date().optional(),
})
export type Bucket = z.infer<typeof BucketSchema>

export const QuoteLegSchema = z.object({
  assetId: z.string().min(1),
  originAssetId: z.string().min(1).optional(),
  weightBps: z.number().int().min(1).max(10_000),
  spendAmount: z.string().min(1),
  spendAmountUsd: z.string().min(1).optional(),
  estimatedOutAmount: z.string().min(1).optional(),
  estimatedOutAmountFormatted: z.string().min(1).optional(),
  estimatedOutAmountUsd: z.string().min(1).optional(),
  minOutAmount: z.string().min(1).optional(),
  minOutAmountFormatted: z.string().min(1).optional(),
  token: TokenDisplaySchema.optional(),
  originToken: TokenDisplaySchema.optional(),
})
export type QuoteLeg = z.infer<typeof QuoteLegSchema>

export const QuotePreviewSchema = z.object({
  bucketId: z.string().min(1),
  fundingTokenId: z.string().min(1),
  fundingTokenTransferAssetId: z.string().min(1).optional(),
  fundingToken: TokenDisplaySchema.optional(),
  kind: z.enum(['INVEST', 'EXIT', 'REBALANCE']),
  spendAmount: z.string().min(1),
  slippageBps: z.number().int().min(0).max(2_000),
  legs: z.array(QuoteLegSchema).min(1),
  disclaimer: z.string().min(1),
})
export type QuotePreview = z.infer<typeof QuotePreviewSchema>

export const DepositDetailsSchema = z.object({
  depositAddress: z.string().min(1),
  chain: z.string().min(1),
  memo: z.string().min(1).optional(),
})
export type DepositDetails = z.infer<typeof DepositDetailsSchema>

export const DepositTypeSchema = z.enum(['INTENTS', 'ORIGIN_CHAIN'])
export type DepositType = z.infer<typeof DepositTypeSchema>

export const OrderStatusSchema = z.enum([
  'KNOWN_DEPOSIT_TX',
  'PENDING_DEPOSIT',
  'PROCESSING',
  'SUCCESS',
  'INCOMPLETE_DEPOSIT',
  'REFUNDED',
  'FAILED',
])
export type OrderStatus = z.infer<typeof OrderStatusSchema>

export const OrderTxHashSchema = z
  .object({
    hash: z.string().min(1),
    // 1Click can return empty strings here; treat those as missing.
    explorerUrl: optionalNonEmptyString(),
  })
  .passthrough()
export type OrderTxHash = z.infer<typeof OrderTxHashSchema>

export const OrderSwapDetailsSchema = z
  .object({
    amountIn: optionalNonEmptyString(),
    amountInFormatted: optionalNonEmptyString(),
    amountOut: optionalNonEmptyString(),
    amountOutFormatted: optionalNonEmptyString(),
    slippage: optionalFiniteNumber(),
    intentHashes: optionalArray(z.string().min(1)),
    nearTxHashes: optionalArray(z.string().min(1)),
    originChainTxHashes: optionalArray(OrderTxHashSchema),
    destinationChainTxHashes: optionalArray(OrderTxHashSchema),
    refundedAmount: optionalNonEmptyString(),
    refundReason: optionalNonEmptyString(),
    depositedAmount: optionalNonEmptyString(),
  })
  .passthrough()
export type OrderSwapDetails = z.infer<typeof OrderSwapDetailsSchema>

export const OrderSwapLegSchema = z.object({
  destinationAssetId: z.string().min(1),
  depositAddress: z.string().min(1),
  depositMemo: z.string().min(1).optional(),
  depositType: z.literal('INTENTS').optional(),
  fundingTokenId: z.string().min(1).optional(),
  amountIn: z.string().min(1),
  amountInFormatted: z.string().min(1),
  minAmountOut: z.string().min(1),
  quotedOutAmountFormatted: z.string().min(1).optional(),
  amountOutFormatted: z.string().min(1).optional(),
  executedOutAmount: z.string().min(1).optional(),
  executedOutAmountFormatted: z.string().min(1).optional(),
  status: OrderStatusSchema,
  updatedAt: z.date().optional(),
  correlationId: z.string().min(1).optional(),
  signature: z.string().min(1).optional(),
  swapDetails: OrderSwapDetailsSchema.optional(),
})
export type OrderSwapLeg = z.infer<typeof OrderSwapLegSchema>

export const OrderSchema = z.object({
  id: z.string().min(1),
  investmentId: z.string().min(1),
  bucketId: z.string().min(1),
  createdAt: z.date(),
  updatedAt: z.date(),
  status: OrderStatusSchema,
  quote: QuotePreviewSchema,
  intentsAccountId: z.string().min(1),
  swapLegs: z.array(OrderSwapLegSchema).min(1),
  depositTxHash: z.string().min(1).optional(),
  depositSubmittedAt: z.date().optional(),
  openSettledAt: z.date().optional(),
  openIntentHash: z.string().min(1).optional(),
  openTxHash: z.string().min(1).optional(),
  openBlockHeight: z.number().int().positive().optional(),
  openBlockTimestamp: z.date().optional(),
})
export type Order = z.infer<typeof OrderSchema>

export const HoldingSchema = z.object({
  assetId: z.string().min(1),
  symbol: z.string().min(1),
  amount: z.string().min(1),
  avgCostUsd: z.string().min(1),
  valueUsd: z.string().min(1),
})
export type Holding = z.infer<typeof HoldingSchema>

export const PnLSummarySchema = z.object({
  costBasisUsd: z.string().min(1),
  valueUsd: z.string().min(1),
  pnlUsd: z.string().min(1),
  pnlPct: z.string().min(1),
})
export type PnLSummary = z.infer<typeof PnLSummarySchema>

export const BucketPnLRowSchema = z.object({
  bucketId: z.string().min(1),
  bucketName: z.string().min(1),
  orderCount: z.number().int().nonnegative(),
  firstBuyAt: z.date(),
  lastBuyAt: z.date(),
  investedUsd: z.string().min(1),
  valueUsd: z.string().min(1),
  pnlUsd: z.string().min(1),
  pnlPct: z.string().min(1),
  balanceChanged: z.boolean(),
  balanceChangedTokenIds: z.array(z.string().min(1)).max(10),
})
export type BucketPnLRow = z.infer<typeof BucketPnLRowSchema>

export const BenchmarkPointSchema = z.object({
  t: z.date(),
  valueUsd: z.number().finite(),
})
export type BenchmarkPoint = z.infer<typeof BenchmarkPointSchema>

export const BenchmarksSchema = z.object({
  btc: z.array(BenchmarkPointSchema),
  sp500: z.array(BenchmarkPointSchema),
  gold: z.array(BenchmarkPointSchema),
})
export type Benchmarks = z.infer<typeof BenchmarksSchema>

export const BenchmarkSeriesSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  points: z.array(BenchmarkPointSchema),
})
export type BenchmarkSeries = z.infer<typeof BenchmarkSeriesSchema>

export const BucketComponentSeriesSchema = z.object({
  assetId: z.string().min(1),
  points: z.array(BenchmarkPointSchema),
})
export type BucketComponentSeries = z.infer<typeof BucketComponentSeriesSchema>

export const BucketComparisonRangeSchema = z.enum([
  '1d',
  '7d',
  '1m',
  '3m',
  '1y',
])
export type BucketComparisonRange = z.infer<typeof BucketComparisonRangeSchema>

export const BucketComparisonIntervalSchema = z.enum(['day', 'hour'])
export type BucketComparisonInterval = z.infer<
  typeof BucketComparisonIntervalSchema
>

export const BucketComparisonSchema = z.object({
  bucketId: z.string().min(1),
  range: BucketComparisonRangeSchema,
  interval: BucketComparisonIntervalSchema,
  days: z.number().int().positive(),
  asOf: z.date().optional(),
  bucket: z.array(BenchmarkPointSchema),
  componentSeries: z.array(BucketComponentSeriesSchema).min(1),
  benchmarks: z.array(BenchmarkSeriesSchema),
})
export type BucketComparison = z.infer<typeof BucketComparisonSchema>

export const BucketPerformanceSummarySchema = z.object({
  startAt: z.date(),
  startValueUsd: z.number().finite(),
  endAt: z.date(),
  endValueUsd: z.number().finite(),
  returnPct: z.number().finite(),
})
export type BucketPerformanceSummary = z.infer<
  typeof BucketPerformanceSummarySchema
>

export const InvestmentStatusSchema = z.enum(['OPEN', 'RUNNING', 'CLOSED'])
export type InvestmentStatus = z.infer<typeof InvestmentStatusSchema>

export const InvestmentComponentSnapshotSchema = z.object({
  assetId: z.string().min(1),
  weightBps: z.number().int().min(1).max(10_000),
})
export type InvestmentComponentSnapshot = z.infer<
  typeof InvestmentComponentSnapshotSchema
>

export const InvestmentSchema = z.object({
  id: z.string().min(1),
  intentsAccountId: z.string().min(1),
  bucketId: z.string().min(1),
  bucketVersion: z.number().int().positive(),
  componentsSnapshot: z
    .array(InvestmentComponentSnapshotSchema)
    .min(1)
    .optional(),
  status: InvestmentStatusSchema,
  createdAt: z.date(),
  updatedAt: z.date(),
  openOrderId: z.string().min(1).optional(),
  closeOrderId: z.string().min(1).optional(),
  openAt: z.date().optional(),
  closeAt: z.date().optional(),
  openIntentHash: z.string().min(1).optional(),
  closeIntentHash: z.string().min(1).optional(),
  openTxHash: z.string().min(1).optional(),
  closeTxHash: z.string().min(1).optional(),
  openBlockHeight: z.number().int().positive().optional(),
  closeBlockHeight: z.number().int().positive().optional(),
  openBlockTimestamp: z.date().optional(),
  closeBlockTimestamp: z.date().optional(),
})
export type Investment = z.infer<typeof InvestmentSchema>

export const InvestmentRowSchema = z.object({
  investmentId: z.string().min(1),
  bucketId: z.string().min(1),
  bucketName: z.string().min(1),
  status: InvestmentStatusSchema,
  createdAt: z.date(),
  openAt: z.date().optional(),
  closeAt: z.date().optional(),
  investedUsd: z.string().min(1),
  valueUsd: z.string().min(1),
  pnlUsd: z.string().min(1),
  pnlPct: z.string().min(1),
})
export type InvestmentRow = z.infer<typeof InvestmentRowSchema>

export const InvestmentCloseRequirementSchema = z.object({
  assetId: z.string().min(1),
  amountBase: z.string().min(1),
  token: TokenDisplaySchema.optional(),
})
export type InvestmentCloseRequirement = z.infer<
  typeof InvestmentCloseRequirementSchema
>

export const InvestmentCloseRequirementsSchema = z.object({
  requirements: z.array(InvestmentCloseRequirementSchema),
  unavailableReason: z.string().min(1).nullable(),
})
export type InvestmentCloseRequirements = z.infer<
  typeof InvestmentCloseRequirementsSchema
>

export const LeaderboardModeSchema = z.enum([
  'ALL',
  'REALISED',
  'VALUE',
  'PAPER',
])
export type LeaderboardMode = z.infer<typeof LeaderboardModeSchema>

export const LeaderboardActorChainTypeSchema = z.enum([
  'evm',
  'solana',
  'near',
  'webauthn',
  'unknown',
])
export type LeaderboardActorChainType = z.infer<
  typeof LeaderboardActorChainTypeSchema
>

export const LeaderboardRowSchema = z.object({
  investmentId: z.string().min(1),
  intentsAccountId: z.string().min(1),
  actorChainType: LeaderboardActorChainTypeSchema,
  actorAddress: z.string().min(1),
  bucketId: z.string().min(1),
  bucketName: z.string().min(1),
  status: InvestmentStatusSchema,
  createdAt: z.date(),
  openAt: z.date().optional(),
  closeAt: z.date().optional(),
  investedUsd: z.string().min(1),
  valueUsd: z.string().min(1),
  pnlUsd: z.string().min(1),
  pnlPct: z.string().min(1),
})
export type LeaderboardRow = z.infer<typeof LeaderboardRowSchema>

export const LeaderboardWalletRowSchema = z.object({
  intentsAccountId: z.string().min(1),
  actorChainType: LeaderboardActorChainTypeSchema,
  actorAddress: z.string().min(1),
  investmentCount: z.number().int().nonnegative(),
  runningCount: z.number().int().nonnegative(),
  closedCount: z.number().int().nonnegative(),
  investedUsd: z.string().min(1),
  valueUsd: z.string().min(1),
  pnlUsd: z.string().min(1),
  pnlPct: z.string().min(1),
  latestActivityAt: z.date(),
})
export type LeaderboardWalletRow = z.infer<typeof LeaderboardWalletRowSchema>

export const FeedItemTypeSchema = z.enum(['BUCKET_ORDER'])
export type FeedItemType = z.infer<typeof FeedItemTypeSchema>

export const FeedActorChainTypeSchema = z.enum([
  'evm',
  'solana',
  'near',
  'webauthn',
  'unknown',
])
export type FeedActorChainType = z.infer<typeof FeedActorChainTypeSchema>

export const FeedCompositionLegSchema = z.object({
  assetId: z.string().min(1),
  symbol: z.string().min(1),
  icon: z.string().min(1).optional(),
  amount: z.string().min(1),
})
export type FeedCompositionLeg = z.infer<typeof FeedCompositionLegSchema>

export const FeedSoldLegSchema = z.object({
  assetId: z.string().min(1),
  symbol: z.string().min(1),
  icon: z.string().min(1).optional(),
  amountIn: z.string().min(1),
})
export type FeedSoldLeg = z.infer<typeof FeedSoldLegSchema>

export const FeedItemSchema = z.object({
  id: z.string().min(1),
  type: FeedItemTypeSchema,
  createdAt: z.date(),
  actorAccountId: z.string().min(1),
  actorChainType: FeedActorChainTypeSchema,
  actorAddress: z.string().min(1),
  bucketId: z.string().min(1),
  bucketName: z.string().min(1),
  bucketCompositionLegs: z.array(FeedCompositionLegSchema),
  orderSoldLegs: z.array(FeedSoldLegSchema),
  investmentId: z.string().min(1),
  orderId: z.string().min(1),
  orderKind: z.enum(['INVEST', 'EXIT', 'REBALANCE']),
  orderSpendAmount: z.string().min(1),
  orderFundingTokenId: z.string().min(1),
  orderFundingTokenSymbol: z.string().min(1),
  orderFundingTokenIcon: z.string().min(1).optional(),
  orderStatus: OrderStatusSchema,
  performance: BucketPerformanceSummarySchema.nullable(),
})
export type FeedItem = z.infer<typeof FeedItemSchema>
