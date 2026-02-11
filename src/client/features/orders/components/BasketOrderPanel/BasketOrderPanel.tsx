import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { BasketOrderFundingSection } from './BasketOrderFundingSection'
import { StatusBanner } from './BasketOrderPanelSections'
import { useBasketOrderSigner } from './useBasketOrderSigner'
import { useBasketOrderStatus } from './useBasketOrderStatus'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { useFundingTokenBalance } from '@/client/features/baskets/hooks/useFundingTokenBalance'
import { useBasketOrderFormState } from '@/client/features/orders/hooks/useBasketOrderFormState'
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

type BasketFundingInput =
  | { mode: 'SINGLE'; fundingTokenId: string }
  | {
      mode: 'MULTI'
      allocations: Array<{ fundingTokenId: string; amountBase: string }>
    }

type BasketOrderConfirmArgs = {
  preview: QuotePreview
  fundingToken: DepositToken
  inputs: {
    basketId: string
    spendAmount: string
    slippageBps: number
    signerChainType: SupportedFundingWalletType
    signerAddress: string
    funding: BasketFundingInput
  }
}

type BasketOrderPanelProps = {
  basketId: string
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  onOpenDeposit: (prefill: DepositPrefill) => void
  onOpenConfirm: (args: BasketOrderConfirmArgs) => void
}

export function BasketOrderPanel({
  basketId,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  onOpenDeposit,
  onOpenConfirm,
}: BasketOrderPanelProps) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const spendAmountInputId = useId()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [
    walletBalanceBaseCanonicalForForm,
    setWalletBalanceBaseCanonicalForForm,
  ] = useState<bigint>(0n)
  const refreshLiveRef = useRef(true)

  useEffect(() => {
    return () => {
      refreshLiveRef.current = false
    }
  }, [])

  const {
    connectedSigners,
    isExecutionWalletConnected,
    signerAddress,
    signerChainType,
    signerDisplayAddress,
    signerWalletState,
    setSignerPreferenceSafe,
  } = useBasketOrderSigner(wallet)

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

  const form = useBasketOrderFormState({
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
    form.reset()
    previewMutation.reset()
  }, [
    basketId,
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

    const totalAvailable =
      form.intentsBalanceBaseCanonical + walletBalanceBaseCanonical

    const formatPercent = (pct: bigint) =>
      formatBaseUnits((totalAvailable * pct) / 100n, canonicalFundingDecimals)

    return {
      pct25: formatPercent(25n),
      pct50: formatPercent(50n),
      max: formatBaseUnits(totalAvailable, canonicalFundingDecimals),
    }
  }, [
    canonicalFundingDecimals,
    form.intentsBalanceBaseCanonical,
    walletBalanceBaseCanonical,
  ])

  const totalAvailableBaseCanonical = useMemo(() => {
    if (form.intentsBalanceBaseCanonical === null) return null
    return form.intentsBalanceBaseCanonical + walletBalanceBaseCanonical
  }, [form.intentsBalanceBaseCanonical, walletBalanceBaseCanonical])

  const totalAvailableFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (totalAvailableBaseCanonical === null) return null
    return formatBaseUnits(
      totalAvailableBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, totalAvailableBaseCanonical])

  const missingTotalBalanceBaseCanonical = useMemo(() => {
    if (form.spendAmountBaseCanonical === null) return null
    if (totalAvailableBaseCanonical === null) return null
    return form.spendAmountBaseCanonical > totalAvailableBaseCanonical
      ? form.spendAmountBaseCanonical - totalAvailableBaseCanonical
      : 0n
  }, [form.spendAmountBaseCanonical, totalAvailableBaseCanonical])

  const missingTotalBalanceFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (missingTotalBalanceBaseCanonical === null) return null
    if (missingTotalBalanceBaseCanonical <= 0n) return null
    return formatBaseUnits(
      missingTotalBalanceBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, missingTotalBalanceBaseCanonical])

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

  const status = useBasketOrderStatus({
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

  const handleRefresh = useCallback(() => {
    if (isRefreshing) return

    setIsRefreshing(true)
    void (async () => {
      try {
        await Promise.all([depositTokensQuery.refetch(), intents.refetch()])
      } finally {
        if (refreshLiveRef.current) {
          setIsRefreshing(false)
        }
      }
    })()
  }, [depositTokensQuery, intents, isRefreshing])

  const handleSelectSigner = useCallback(
    (type: SupportedFundingWalletType) => {
      setSignerPreferenceSafe(type)
      previewMutation.reset()
    },
    [previewMutation.reset, setSignerPreferenceSafe],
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

    previewMutation.mutate(
      {
        basketId,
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
        onSuccess: (preview) => {
          const fundingToken =
            form.symbolTokens.find((token) => token.icon) ??
            form.symbolTokens.at(0)
          if (!fundingToken) return

          onOpenConfirm({
            preview,
            fundingToken,
            inputs: {
              basketId,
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
    basketId,
    form,
    fundingAllocations,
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
    previewMutation.isPending || (!showDepositAction && !canReview)

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>
      <div className="mt-1 text-t9 text-muted">
        Fund from Intents. Auto-split across chains.
      </div>

      <div className="mt-4 grid gap-6 text-t10">
        <BasketOrderFundingSection
          spendAmountInputId={spendAmountInputId}
          form={form}
          spendPresets={spendPresets}
          fundingCapacity={{
            totalAvailableBaseCanonical,
            totalAvailableFormatted,
            missingTotalBalanceBaseCanonical,
            missingTotalBalanceFormatted,
          }}
          intents={{
            accountId: intents.intentsAccountId,
            isLoading: intents.isLoading,
            errorMessage: intents.errorMessage,
          }}
          signer={{
            connectedSigners,
            chainType: signerChainType,
            displayAddress: signerDisplayAddress,
            address: signerAddress,
          }}
          positiveTokenBalances={positiveTokenBalances}
          isRefreshing={isRefreshing}
          actions={{
            refresh: handleRefresh,
            resetPreview: previewMutation.reset,
            selectSigner: handleSelectSigner,
            openDeposit: onOpenDeposit,
          }}
        />

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isReviewButtonDisabled}
            onClick={handleReviewQuote}
          >
            {previewMutation.isPending
              ? 'Reviewing…'
              : showDepositAction
                ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
                : 'Review quote'}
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
