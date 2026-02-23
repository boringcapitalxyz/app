import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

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
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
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
  const handledRefreshNonceRef = useRef(0)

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
        await Promise.all([intents.refetch(), walletFundingBalance.refetch()])
      } finally {
        setIsPostDepositRefreshing(false)
      }
    })()
  }, [intents.refetch, postDepositRefreshNonce, walletFundingBalance.refetch])

  useEffect(() => {
    form.reset()
    previewMutation.reset()
  }, [
    bucketId,
    defaultSlippageBps,
    defaultSpendAmount,
    form.reset,
    previewMutation.reset,
  ])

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
    previewIsPending: previewMutation.isPending,
  })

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

    previewMutation.mutate(
      {
        kind: 'INVEST',
        bucketId,
        ...(investmentId ? { investmentId } : {}),
        ...(components ? { components } : {}),
        funding: {
          mode: 'MULTI',
          allocations: fundingAllocations,
        },
        spendAmount: form.spendAmount.trim(),
        slippageBps: form.parsedSlippageBps,
        intentsAccountId: intents.intentsAccountId,
        depositType: 'INTENTS',
      },
      {
        onSuccess: (previewResult) => {
          if (previewResult.kind !== 'INVEST') return
          const preview = previewResult.quotePreview
          const fundingToken =
            form.symbolTokens.find((token) => token.icon) ??
            form.symbolTokens.at(0)
          if (!fundingToken) return

          onOpenConfirm({
            preview,
            fundingToken,
            inputs: {
              investmentId,
              bucketId,
              spendAmount: form.spendAmount.trim(),
              slippageBps: form.parsedSlippageBps,
              signerChainType,
              signerAddress,
              funding: {
                mode: 'MULTI',
                allocations: fundingAllocations,
              },
            },
          })
        },
      },
    )
  }, [
    bucketId,
    components,
    form,
    fundingAllocations,
    investmentId,
    intents.intentsAccountId,
    onOpenConfirm,
    onOpenDeposit,
    previewMutation,
    signerAddress,
    signerChainType,
  ])

  const showDepositAction =
    Boolean(form.missingIntentsBalanceFormatted) && Boolean(form.fundingSymbol)
  const isReviewButtonDisabled =
    previewMutation.isPending ||
    isPostDepositRefreshing ||
    (!showDepositAction && !canReview)

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>
      <div className="mt-1 text-t9 text-muted">
        Fund from Intents. Auto-split across chains.
      </div>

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
            {previewMutation.isPending
              ? 'INVESTING…'
              : showDepositAction
                ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
                : 'INVEST'}
          </button>
        </div>

        <StatusBanner tone={status.tone}>
          <span className="font-bold">Next:</span> {status.message}
        </StatusBanner>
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
    </section>
  )
}
