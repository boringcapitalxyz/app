import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { BucketOrderConversionModal } from './BucketOrderConversionModal'
import { BucketOrderFundingSection } from './BucketOrderFundingSection'
import { StatusBanner } from './BucketOrderPanelSections'
import { useBucketOrderSigner } from './useBucketOrderSigner'
import { useBucketOrderStatus } from './useBucketOrderStatus'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { useFundingTokenBalance } from '@/client/features/buckets/hooks/useFundingTokenBalance'
import { useBucketOrderFormState } from '@/client/features/orders/hooks/useBucketOrderFormState'
import { useIntentsBalances } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { normalizeSymbol } from '@/client/ui/lib/tokenSymbolOptions'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import {
  convertBaseUnits,
  decimalToBaseUnits,
  formatBaseUnits,
} from '@/shared/domain/units'

type DepositPrefill = {
  originAssetId?: string
  amount?: string
}

type BucketFundingInput =
  | { mode: 'SINGLE'; fundingTokenId: string }
  | {
      mode: 'MULTI'
      allocations: Array<{ fundingTokenId: string; amountBase: string }>
    }

type BucketOrderConfirmArgs = {
  preview: QuotePreview
  fundingToken: DepositToken
  inputs: {
    investmentId?: string
    bucketId: string
    spendAmount: string
    slippageBps: number
    signerChainType: SupportedFundingWalletType
    signerAddress: string
    funding: BucketFundingInput
  }
}

type NoLiquidityFallbackCandidate = {
  token: DepositToken
  preview: QuotePreview
  availableBase: bigint
  requiredBase: bigint
}

type NoLiquidityRoutingSuggestion = {
  failedSymbols: Array<string>
  sourceFundingToken: DepositToken | null
  candidates: Array<NoLiquidityFallbackCandidate>
}

type ConversionPlan = {
  candidate: NoLiquidityFallbackCandidate
  sourceToken: DepositToken
  amount: string
}

const BASE_UNITS_TEN = 10n

function powBaseUnits(exp: number): bigint {
  let out = 1n
  for (let idx = 0; idx < exp; idx += 1) {
    out *= BASE_UNITS_TEN
  }
  return out
}

function convertBaseUnitsCeil(
  amount: bigint,
  fromDecimals: number,
  toDecimals: number,
): bigint {
  if (amount <= 0n) return 0n
  if (fromDecimals === toDecimals) return amount

  if (fromDecimals < toDecimals) {
    return amount * powBaseUnits(toDecimals - fromDecimals)
  }

  const divisor = powBaseUnits(fromDecimals - toDecimals)
  return (amount + divisor - 1n) / divisor
}

function safeParseBaseUnits(raw: string | null | undefined): bigint {
  if (!raw) return 0n
  try {
    return BigInt(raw)
  } catch {
    return 0n
  }
}

function extractNoLiquiditySymbols(message: string): Array<string> {
  const trimmed = message.trim()
  const withSymbols = trimmed.match(
    /no liquidity is currently available for:\s*(?<symbols>[^.]+)\./i,
  )
  if (!withSymbols || !withSymbols.groups) return []
  const rawSymbols = withSymbols.groups.symbols.trim()
  if (!rawSymbols) return []
  return rawSymbols
    .split(',')
    .map((symbol) => symbol.trim())
    .filter(Boolean)
}

type BucketOrderPanelProps = {
  investmentId?: string
  bucketId: string
  components?: Array<{ assetId: string; weightBps: number }>
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  postDepositRefreshNonce?: number
  onOpenDeposit: (prefill: DepositPrefill) => void
  onOpenConfirm: (args: BucketOrderConfirmArgs) => void
}

export function BucketOrderPanel({
  investmentId,
  bucketId,
  components,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  postDepositRefreshNonce,
  onOpenDeposit,
  onOpenConfirm,
}: BucketOrderPanelProps) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const spendAmountInputId = useId()
  const [
    walletBalanceBaseCanonicalForForm,
    setWalletBalanceBaseCanonicalForForm,
  ] = useState<bigint>(0n)
  const [isPostDepositRefreshing, setIsPostDepositRefreshing] = useState(false)
  const [routingSuggestion, setRoutingSuggestion] =
    useState<NoLiquidityRoutingSuggestion | null>(null)
  const [isRoutingProbePending, setIsRoutingProbePending] = useState(false)
  const [conversionPlan, setConversionPlan] = useState<ConversionPlan | null>(
    null,
  )
  const handledRefreshNonceRef = useRef(0)
  const routingProbeRunIdRef = useRef(0)
  const autoOpenedConversionKeyRef = useRef<string | null>(null)

  const {
    isExecutionWalletConnected,
    signerAddress,
    signerChainType,
    signerWalletState,
  } = useBucketOrderSigner(wallet)

  const depositTokensQuery = useQuery(trpc.deposit.tokens.queryOptions())
  const depositTokens = (depositTokensQuery.data ?? []) as Array<DepositToken>
  const depositTokenIds = useMemo(
    () => depositTokens.map((token) => token.id).filter(Boolean),
    [depositTokens],
  )

  const intents = useIntentsBalances({
    walletState: signerWalletState,
    additionalTokenIds: depositTokenIds,
    tokenSource: 'owned',
  })

  const form = useBucketOrderFormState({
    tokens: intents.tokens,
    balancesByTokenId: intents.balancesByTokenId,
    depositTokenIds,
    defaultFundingTokenId,
    defaultSpendAmount,
    defaultSlippageBps,
    walletBalanceBaseCanonical: walletBalanceBaseCanonicalForForm,
    signerChainType,
    intentsAccountId: intents.intentsAccountId,
    intentsIsLoading: intents.isLoading,
    intentsErrorMessage: intents.errorMessage,
  })

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })
  const formResetRef = useLatestRef(form.reset)
  const previewResetRef = useLatestRef(previewMutation.reset)
  const fallbackProbeMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const canonicalFundingDecimals = form.canonicalFundingDecimals
  const positiveTokenBalances = form.tokenBalances.filter(
    (balance) => balance.balanceBaseNative > 0n,
  )

  const selectedFundingWalletToken = useMemo(() => {
    if (form.symbolTokens.length === 0) return null

    if (form.preferredDepositTokenId) {
      const preferredToken = form.symbolTokens.find(
        (token) => token.id === form.preferredDepositTokenId,
      )
      if (preferredToken) return preferredToken
    }

    return form.symbolTokens[0] ?? null
  }, [form.preferredDepositTokenId, form.symbolTokens])

  const walletFundingBalance = useFundingTokenBalance({
    token: selectedFundingWalletToken,
  })
  const refetchIntentsBalances = intents.refetch
  const refetchWalletFundingBalance = walletFundingBalance.refetch

  const walletBalanceBaseCanonical = useMemo(() => {
    if (canonicalFundingDecimals === null || !selectedFundingWalletToken) {
      return 0n
    }

    const maxSpendAmount = walletFundingBalance.maxSpendAmount?.trim()
    if (!maxSpendAmount) return 0n

    try {
      const maxSpendAmountBaseNative = decimalToBaseUnits(
        maxSpendAmount,
        selectedFundingWalletToken.decimals,
      )
      return convertBaseUnits(
        maxSpendAmountBaseNative,
        selectedFundingWalletToken.decimals,
        canonicalFundingDecimals,
      )
    } catch {
      return 0n
    }
  }, [
    canonicalFundingDecimals,
    selectedFundingWalletToken,
    walletFundingBalance.maxSpendAmount,
  ])

  useEffect(() => {
    setWalletBalanceBaseCanonicalForForm((prev) =>
      prev === walletBalanceBaseCanonical ? prev : walletBalanceBaseCanonical,
    )
  }, [walletBalanceBaseCanonical])

  useEffect(() => {
    const refreshNonce = postDepositRefreshNonce ?? 0
    if (refreshNonce <= 0) return
    if (refreshNonce === handledRefreshNonceRef.current) return
    handledRefreshNonceRef.current = refreshNonce

    setIsPostDepositRefreshing(true)

    void (async () => {
      try {
        await Promise.all([
          refetchIntentsBalances(),
          refetchWalletFundingBalance(),
        ])
      } finally {
        setIsPostDepositRefreshing(false)
      }
    })()
  }, [
    postDepositRefreshNonce,
    refetchIntentsBalances,
    refetchWalletFundingBalance,
  ])

  useEffect(() => {
    formResetRef.current()
    previewResetRef.current()
    setRoutingSuggestion(null)
    setIsRoutingProbePending(false)
    setConversionPlan(null)
    routingProbeRunIdRef.current += 1
    autoOpenedConversionKeyRef.current = null
  }, [bucketId, defaultSlippageBps, defaultSpendAmount])

  const spendPresets = useMemo(() => {
    if (
      canonicalFundingDecimals === null ||
      form.intentsBalanceBaseCanonical === null
    ) {
      return null
    }

    const intentsAvailableBaseCanonical = form.intentsBalanceBaseCanonical
    const maxWithWalletBaseCanonical =
      intentsAvailableBaseCanonical + walletBalanceBaseCanonical
    const pct25BaseCanonical = (intentsAvailableBaseCanonical * 25n) / 100n
    const pct50BaseCanonical = (intentsAvailableBaseCanonical * 50n) / 100n

    const formatPreset = (amountBaseCanonical: bigint) =>
      formatBaseUnits(amountBaseCanonical, canonicalFundingDecimals)

    return {
      pct25: formatPreset(pct25BaseCanonical),
      pct50: formatPreset(pct50BaseCanonical),
      maxIntents: formatPreset(intentsAvailableBaseCanonical),
      maxWithWallet: formatPreset(maxWithWalletBaseCanonical),
      pct25BaseCanonical,
      pct50BaseCanonical,
      maxIntentsBaseCanonical: intentsAvailableBaseCanonical,
      maxWithWalletBaseCanonical,
      hasWalletExtension:
        maxWithWalletBaseCanonical > intentsAvailableBaseCanonical,
    }
  }, [
    canonicalFundingDecimals,
    form.intentsBalanceBaseCanonical,
    walletBalanceBaseCanonical,
  ])

  const fundingAllocations = useMemo(() => {
    return form.fundingAllocations.map((allocation) => ({
      fundingTokenId: allocation.token.id,
      amountBase: allocation.amountBase.toString(),
    }))
  }, [form.fundingAllocations])

  const spendAmountTrimmed = form.spendAmount.trim()
  const sourceFundingToken = useMemo(() => {
    const tokenIds = Array.from(
      new Set(
        fundingAllocations.map((allocation) => allocation.fundingTokenId),
      ),
    )
    if (tokenIds.length !== 1) return null
    return intents.tokens.find((token) => token.id === tokenIds[0]) ?? null
  }, [fundingAllocations, intents.tokens])

  const fallbackSymbolPriority = useMemo(() => {
    const currentSymbol = normalizeSymbol(form.fundingSymbol)
    if (currentSymbol === 'USDT') {
      return ['USDT', 'USDC'] as const
    }
    return ['USDC', 'USDT'] as const
  }, [form.fundingSymbol])

  const fallbackFundingTokens = useMemo(() => {
    const out: Array<DepositToken> = []
    const seen = new Set<string>()

    for (const symbol of fallbackSymbolPriority) {
      const candidate = intents.tokens.find(
        (token) =>
          normalizeSymbol(token.symbol) === symbol &&
          token.blockchain === 'near',
      )
      if (!candidate) continue
      if (seen.has(candidate.id)) continue
      seen.add(candidate.id)
      out.push(candidate)
    }

    return out
  }, [fallbackSymbolPriority, intents.tokens])

  useEffect(() => {
    setRoutingSuggestion(null)
    setIsRoutingProbePending(false)
    setConversionPlan(null)
    routingProbeRunIdRef.current += 1
    autoOpenedConversionKeyRef.current = null
  }, [
    form.fundingSymbol,
    form.parsedSlippageBps,
    spendAmountTrimmed,
    fundingAllocations,
  ])

  const canReview =
    Boolean(form.fundingSymbol) &&
    Boolean(signerChainType) &&
    Boolean(signerAddress) &&
    Boolean(intents.intentsAccountId) &&
    form.intentsBalanceBaseCanonical !== null &&
    fundingAllocations.length > 0 &&
    form.isSpendAmountValid &&
    form.missingIntentsBalanceBaseCanonical === 0n

  const status = useBucketOrderStatus({
    form: {
      canonicalFundingDecimals: form.canonicalFundingDecimals,
      fundingSymbol: form.fundingSymbol,
      isSpendAmountTooPrecise: form.isSpendAmountTooPrecise,
      isSpendAmountValid: form.isSpendAmountValid,
      missingIntentsBalanceFormatted: form.missingIntentsBalanceFormatted,
    },
    signerChainType,
    signerAddress,
    intents: {
      intentsAccountId: intents.intentsAccountId,
      isLoading: intents.isLoading,
      errorMessage: intents.errorMessage,
    },
    previewErrorMessage: previewMutation.error?.message ?? null,
    previewIsPending:
      previewMutation.isPending || fallbackProbeMutation.isPending,
  })

  const openInvestConfirm = useCallback(
    (args: {
      preview: QuotePreview
      funding: BucketFundingInput
      fundingToken: DepositToken
    }) => {
      if (!signerChainType || !signerAddress) return
      onOpenConfirm({
        preview: args.preview,
        fundingToken: args.fundingToken,
        inputs: {
          investmentId,
          bucketId,
          spendAmount: spendAmountTrimmed,
          slippageBps: form.parsedSlippageBps,
          signerChainType,
          signerAddress,
          funding: args.funding,
        },
      })
    },
    [
      bucketId,
      form.parsedSlippageBps,
      investmentId,
      onOpenConfirm,
      signerAddress,
      signerChainType,
      spendAmountTrimmed,
    ],
  )

  const buildConversionPlan = useCallback(
    (
      candidate: NoLiquidityFallbackCandidate,
      sourceToken: DepositToken | null,
    ): ConversionPlan | null => {
      if (!sourceToken) return null
      if (sourceToken.id === candidate.token.id) return null

      const shortfallBase = candidate.requiredBase - candidate.availableBase
      if (shortfallBase <= 0n) return null

      const sourceAmountBase = convertBaseUnitsCeil(
        shortfallBase,
        candidate.token.decimals,
        sourceToken.decimals,
      )
      if (sourceAmountBase <= 0n) return null

      const amount = formatBaseUnits(
        sourceAmountBase,
        sourceToken.decimals,
      ).trim()
      if (!amount || amount === '0') return null

      return {
        candidate,
        sourceToken,
        amount,
      }
    },
    [],
  )

  const openConversionForCandidate = useCallback(
    (args: {
      candidate: NoLiquidityFallbackCandidate
      sourceToken: DepositToken | null
      autoOpenKey?: string
    }): boolean => {
      const plan = buildConversionPlan(args.candidate, args.sourceToken)
      if (!plan) return false

      if (args.autoOpenKey) {
        if (autoOpenedConversionKeyRef.current === args.autoOpenKey) {
          return false
        }
        autoOpenedConversionKeyRef.current = args.autoOpenKey
      }

      setConversionPlan(plan)
      return true
    },
    [buildConversionPlan],
  )

  const runFallbackProbe = useCallback(
    async (args: {
      failedMessage: string
      sourceFundingToken: DepositToken | null
      basePreviewInput: {
        kind: 'INVEST'
        bucketId: string
        investmentId?: string
        components?: Array<{ assetId: string; weightBps: number }>
        spendAmount: string
        slippageBps: number
        intentsAccountId: string
        depositType: 'INTENTS'
      }
    }) => {
      if (fallbackFundingTokens.length === 0) return

      const runId = ++routingProbeRunIdRef.current
      setIsRoutingProbePending(true)

      const candidates: Array<NoLiquidityFallbackCandidate> = []
      for (const token of fallbackFundingTokens) {
        try {
          const previewResult = await fallbackProbeMutation.mutateAsync({
            ...args.basePreviewInput,
            funding: {
              mode: 'SINGLE',
              fundingTokenId: token.id,
            },
          })
          if (previewResult.kind !== 'INVEST') continue

          const requiredBase = decimalToBaseUnits(
            args.basePreviewInput.spendAmount,
            token.decimals,
          )
          const availableBase = safeParseBaseUnits(
            intents.balancesByTokenId[token.id],
          )

          candidates.push({
            token,
            preview: previewResult.quotePreview,
            availableBase,
            requiredBase,
          })
        } catch {
          // Probe best-effort only; keep looking for alternate candidates.
        }
      }

      if (routingProbeRunIdRef.current !== runId) return
      setIsRoutingProbePending(false)
      setRoutingSuggestion({
        failedSymbols: extractNoLiquiditySymbols(args.failedMessage),
        sourceFundingToken: args.sourceFundingToken,
        candidates,
      })

      const candidateForConversion = candidates.find(
        (candidate) => candidate.availableBase < candidate.requiredBase,
      )
      if (!candidateForConversion) return

      const preferredSourceToken =
        selectedFundingWalletToken ?? args.sourceFundingToken
      const autoOpenKey = [
        args.basePreviewInput.bucketId,
        args.basePreviewInput.spendAmount,
        preferredSourceToken?.id ?? 'none',
        candidateForConversion.token.id,
        candidateForConversion.availableBase.toString(),
        candidateForConversion.requiredBase.toString(),
      ].join(':')

      openConversionForCandidate({
        candidate: candidateForConversion,
        sourceToken: preferredSourceToken,
        autoOpenKey,
      })
    },
    [
      fallbackFundingTokens,
      fallbackProbeMutation,
      intents.balancesByTokenId,
      openConversionForCandidate,
      selectedFundingWalletToken,
    ],
  )

  const reviewWithFunding = useCallback(
    async (args: {
      funding: BucketFundingInput
      fundingToken: DepositToken
    }) => {
      if (!intents.intentsAccountId) return

      setRoutingSuggestion(null)
      setIsRoutingProbePending(false)
      setConversionPlan(null)
      routingProbeRunIdRef.current += 1
      autoOpenedConversionKeyRef.current = null

      try {
        const previewResult = await previewMutation.mutateAsync({
          kind: 'INVEST',
          bucketId,
          ...(investmentId ? { investmentId } : {}),
          ...(components ? { components } : {}),
          funding: args.funding,
          spendAmount: spendAmountTrimmed,
          slippageBps: form.parsedSlippageBps,
          intentsAccountId: intents.intentsAccountId,
          depositType: 'INTENTS',
        })

        if (previewResult.kind !== 'INVEST') return
        openInvestConfirm({
          preview: previewResult.quotePreview,
          funding: args.funding,
          fundingToken: args.fundingToken,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (!/no liquidity/i.test(message)) return
        await runFallbackProbe({
          failedMessage: message,
          sourceFundingToken,
          basePreviewInput: {
            kind: 'INVEST',
            bucketId,
            ...(investmentId ? { investmentId } : {}),
            ...(components ? { components } : {}),
            spendAmount: spendAmountTrimmed,
            slippageBps: form.parsedSlippageBps,
            intentsAccountId: intents.intentsAccountId,
            depositType: 'INTENTS',
          },
        })
      }
    },
    [
      bucketId,
      components,
      form.parsedSlippageBps,
      intents.intentsAccountId,
      investmentId,
      openInvestConfirm,
      previewMutation,
      runFallbackProbe,
      sourceFundingToken,
      spendAmountTrimmed,
    ],
  )

  const handleReviewQuote = useCallback(() => {
    if (!form.fundingSymbol) return

    if (form.missingIntentsBalanceFormatted) {
      onOpenDeposit({
        originAssetId: form.preferredDepositTokenId ?? undefined,
        amount: form.missingIntentsBalanceFormatted,
      })
      return
    }

    if (!signerChainType || !signerAddress || !intents.intentsAccountId) return
    if (fundingAllocations.length === 0) return

    const fundingToken =
      form.symbolTokens.find((token) => token.icon) ?? form.symbolTokens.at(0)
    if (!fundingToken) return

    void reviewWithFunding({
      funding: {
        mode: 'MULTI',
        allocations: fundingAllocations,
      },
      fundingToken,
    })
  }, [
    form,
    fundingAllocations,
    intents.intentsAccountId,
    onOpenDeposit,
    reviewWithFunding,
    signerAddress,
    signerChainType,
  ])

  const handleUseFallbackRoute = useCallback(
    (candidate: NoLiquidityFallbackCandidate) => {
      setRoutingSuggestion(null)
      setConversionPlan(null)
      form.setFundingSymbol(normalizeSymbol(candidate.token.symbol))
      previewMutation.reset()
      openInvestConfirm({
        preview: candidate.preview,
        funding: {
          mode: 'SINGLE',
          fundingTokenId: candidate.token.id,
        },
        fundingToken: candidate.token,
      })
      autoOpenedConversionKeyRef.current = null
    },
    [form, openInvestConfirm, previewMutation],
  )

  const handleConvertedRoute = useCallback(async () => {
    const activePlan = conversionPlan
    if (!activePlan) return

    setIsPostDepositRefreshing(true)
    try {
      await Promise.all([
        refetchIntentsBalances(),
        refetchWalletFundingBalance(),
      ])
    } finally {
      setIsPostDepositRefreshing(false)
    }

    await reviewWithFunding({
      funding: {
        mode: 'SINGLE',
        fundingTokenId: activePlan.candidate.token.id,
      },
      fundingToken: activePlan.candidate.token,
    })
  }, [
    conversionPlan,
    refetchIntentsBalances,
    refetchWalletFundingBalance,
    reviewWithFunding,
  ])

  const showDepositAction =
    Boolean(form.missingIntentsBalanceFormatted) && Boolean(form.fundingSymbol)
  const isReviewButtonDisabled =
    previewMutation.isPending ||
    fallbackProbeMutation.isPending ||
    isPostDepositRefreshing ||
    (!showDepositAction && !canReview)

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>

      <div className="mt-4 grid gap-6 text-t10">
        <BucketOrderFundingSection
          spendAmountInputId={spendAmountInputId}
          form={form}
          spendPresets={spendPresets}
          intents={{
            accountId: intents.intentsAccountId,
            isLoading: intents.isLoading,
            errorMessage: intents.errorMessage,
          }}
          isRefreshingBalances={isPostDepositRefreshing}
          positiveTokenBalances={positiveTokenBalances}
          actions={{
            resetPreview: previewMutation.reset,
            openDeposit: onOpenDeposit,
          }}
        />

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isReviewButtonDisabled}
            onClick={handleReviewQuote}
          >
            {previewMutation.isPending ? (
              'INVESTING…'
            ) : showDepositAction ? (
              <>
                Deposit{' '}
                <TokenAmount value={form.missingIntentsBalanceFormatted} />{' '}
                {form.fundingSymbol}
              </>
            ) : (
              'INVEST'
            )}
          </button>
        </div>

        <StatusBanner tone={status.tone}>
          <span className="font-bold">Next:</span> {status.message}
        </StatusBanner>

        {isRoutingProbePending ? (
          <div className="t-panel text-t9 text-muted">
            Checking NEAR USDC/USDT fallback routes…
          </div>
        ) : null}

        {routingSuggestion && !isRoutingProbePending ? (
          <div className="t-panel space-y-2 text-t10">
            <div className="font-bold uppercase tracking-wide">
              Routing Suggestions
            </div>
            <div className="text-t9 text-muted">
              {routingSuggestion.failedSymbols.length > 0 ? (
                <span>
                  Unroutable assets:{' '}
                  <span className="font-mono">
                    {routingSuggestion.failedSymbols.join(', ')}
                  </span>
                </span>
              ) : (
                <span>
                  The selected funding route failed liquidity checks. Try an
                  alternate funding path.
                </span>
              )}
            </div>

            {routingSuggestion.candidates.length === 0 ? (
              <div className="text-t9 text-muted">
                No alternate NEAR USDC/USDT route quoted successfully right now.
              </div>
            ) : (
              <div className="space-y-2">
                {routingSuggestion.candidates.map((candidate) => {
                  const hasSufficientBalance =
                    candidate.availableBase >= candidate.requiredBase
                  const availableFormatted = formatBaseUnits(
                    candidate.availableBase,
                    candidate.token.decimals,
                  )
                  const requiredFormatted = formatBaseUnits(
                    candidate.requiredBase,
                    candidate.token.decimals,
                  )
                  const chainLabel = getChainLabelFromSlug(
                    candidate.token.blockchain,
                  )
                  const conversionSourceToken =
                    selectedFundingWalletToken ??
                    routingSuggestion.sourceFundingToken
                  const candidateConversionPlan = buildConversionPlan(
                    candidate,
                    conversionSourceToken,
                  )

                  return (
                    <div
                      key={candidate.token.id}
                      className="border border-ink p-2 space-y-2"
                    >
                      <div className="text-t9">
                        <span className="font-mono">
                          {candidate.token.symbol} ({chainLabel})
                        </span>{' '}
                        balance: <TokenAmount value={availableFormatted} /> /
                        required: <TokenAmount value={requiredFormatted} />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="t-btn t-btn-primary"
                          onClick={() => handleUseFallbackRoute(candidate)}
                          disabled={!hasSufficientBalance}
                        >
                          Use {candidate.token.symbol} ({chainLabel})
                        </button>
                      </div>
                      {!hasSufficientBalance ? (
                        <div className="space-y-2">
                          {candidateConversionPlan ? (
                            <button
                              type="button"
                              className="t-btn"
                              onClick={() => {
                                openConversionForCandidate({
                                  candidate,
                                  sourceToken: conversionSourceToken,
                                })
                              }}
                            >
                              Convert{' '}
                              <TokenAmount
                                value={candidateConversionPlan.amount}
                              />{' '}
                              {candidateConversionPlan.sourceToken.symbol} (
                              {getChainLabelFromSlug(
                                candidateConversionPlan.sourceToken.blockchain,
                              )}
                              )
                            </button>
                          ) : null}

                          <div className="text-t9 text-muted">
                            {routingSuggestion.sourceFundingToken ? (
                              <span>
                                Insufficient {candidate.token.symbol} (
                                {chainLabel}) balance. Convert{' '}
                                {routingSuggestion.sourceFundingToken.symbol}{' '}
                                manually, then retry.
                              </span>
                            ) : (
                              <span>
                                Conversion suggestion is unavailable for
                                multi-token funding selections.
                              </span>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {!isExecutionWalletConnected ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-paper/95 p-3">
          <div className="w-full max-w-md border border-ink bg-paper p-3 text-t10">
            <div className="font-bold">
              Connect an EVM, Solana, NEAR, or Passkey wallet
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="t-btn t-btn-primary"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }
                  requestConnectWalletOpen()
                }}
              >
                SIGN IN
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {conversionPlan ? (
        <BucketOrderConversionModal
          isOpen
          sourceToken={conversionPlan.sourceToken}
          destinationToken={conversionPlan.candidate.token}
          amount={conversionPlan.amount}
          slippageBps={form.parsedSlippageBps}
          intentsAccountId={intents.intentsAccountId}
          onClose={() => setConversionPlan(null)}
          onConverted={handleConvertedRoute}
        />
      ) : null}
    </section>
  )
}
