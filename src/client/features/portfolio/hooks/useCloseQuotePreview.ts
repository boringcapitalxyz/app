import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { pickCloseToTokenId } from '../components/closeRoutes'
import { isSupportedOrderChainType } from './useCloseEligibility'
import type {
  CloseSkippedLeg,
  CloseToSymbol,
} from '../components/CloseInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { presentAppError } from '@/client/ui/state/errorPresenter'

type UseCloseQuotePreviewArgs = {
  exitInvestmentId: string | null
  exitInvestmentStatus: InvestmentRow['status'] | null
  closeQuoteSymbol: CloseToSymbol
  exitTokenUniverse: Array<DepositToken>
  walletAddress: string | undefined
  walletChainType: ChainType | undefined
  walletNetwork: string | undefined
  isExitDetailsLoading: boolean
  hasExitDetails: boolean
  exitDetailsActiveOrderId: string | null
  exitDetailsStatus: InvestmentRow['status'] | null
  exitOpenOrderStatus: string | null
  exitDetailsUpdatedAt: number
}

export function useCloseQuotePreview(args: UseCloseQuotePreviewArgs): {
  quotePreview: QuotePreview | null
  skippedLegs: Array<CloseSkippedLeg>
  error: PresentedAppError | null
  errorMessage: string | null
  isLoading: boolean
  reset: () => void
} {
  const trpc = useTRPC()
  const previewOrderMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const [quotePreview, setQuotePreview] = useState<QuotePreview | null>(null)
  const [skippedLegs, setSkippedLegs] = useState<Array<CloseSkippedLeg>>([])
  const [error, setError] = useState<PresentedAppError | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const previewOrderMutateAsyncRef = useRef(previewOrderMutation.mutateAsync)
  previewOrderMutateAsyncRef.current = previewOrderMutation.mutateAsync

  const previewOrderResetRef = useRef(previewOrderMutation.reset)
  previewOrderResetRef.current = previewOrderMutation.reset

  const lastCloseQuoteRequestKeyRef = useRef<string | null>(null)

  const clearQuoteState = useCallback((nextIsLoading: boolean) => {
    setQuotePreview((prev) => (prev === null ? prev : null))
    setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
    setError((prev) => (prev === null ? prev : null))
    setIsLoading((prev) => (prev === nextIsLoading ? prev : nextIsLoading))
  }, [])

  const reset = useCallback(() => {
    lastCloseQuoteRequestKeyRef.current = null
    clearQuoteState(false)
    previewOrderResetRef.current()
  }, [clearQuoteState])

  useEffect(() => {
    const exitInvestmentId = args.exitInvestmentId
    if (!exitInvestmentId || args.exitInvestmentStatus === 'OPEN') {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    const walletAddress = args.walletAddress
    const walletChain = args.walletChainType
    if (
      !walletAddress ||
      !walletChain ||
      !isSupportedOrderChainType(walletChain)
    ) {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    const closeToTokenId = pickCloseToTokenId({
      tokens: args.exitTokenUniverse,
      closeToSymbol: args.closeQuoteSymbol,
      walletChainType: walletChain,
      walletNetwork: args.walletNetwork,
    })
    if (!closeToTokenId) {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    if (args.isExitDetailsLoading) {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(true)
      return
    }
    if (!args.hasExitDetails) {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    if (
      args.exitDetailsActiveOrderId ||
      args.exitDetailsStatus !== 'RUNNING' ||
      args.exitOpenOrderStatus !== 'SUCCESS'
    ) {
      lastCloseQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    const previewRequestKey = [
      exitInvestmentId,
      args.closeQuoteSymbol,
      closeToTokenId,
      walletAddress,
      walletChain,
      args.walletNetwork ?? '',
      String(args.exitDetailsUpdatedAt),
    ].join('|')
    if (lastCloseQuoteRequestKeyRef.current === previewRequestKey) {
      return
    }
    lastCloseQuoteRequestKeyRef.current = previewRequestKey

    let cancelled = false
    setIsLoading((prev) => (prev ? prev : true))
    setError((prev) => (prev === null ? prev : null))

    previewOrderMutateAsyncRef
      .current({
        kind: 'EXIT',
        investmentId: exitInvestmentId,
        exitToTokenId: closeToTokenId,
        slippageBps: 50,
        userAddress: walletAddress,
        userChainType: walletChain,
      })
      .then((previewResult) => {
        if (cancelled) return
        if (previewResult.kind !== 'EXIT') {
          setQuotePreview((prev) => (prev === null ? prev : null))
          setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
          setError(
            presentAppError(
              createClientAppError({
                domain: 'SYSTEM',
                reason: 'UNEXPECTED',
              }),
            ),
          )
          return
        }

        setQuotePreview(previewResult.quotePreview)
        setSkippedLegs(previewResult.skippedLegs)
        setError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setQuotePreview((prev) => (prev === null ? prev : null))
        setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
        setError(presentAppError(err))
      })
      .finally(() => {
        if (cancelled) return
        setIsLoading((prev) => (prev ? false : prev))
      })

    return () => {
      cancelled = true
    }
  }, [
    args.exitDetailsActiveOrderId,
    args.exitDetailsStatus,
    args.exitDetailsUpdatedAt,
    args.exitInvestmentId,
    args.exitInvestmentStatus,
    args.exitOpenOrderStatus,
    args.closeQuoteSymbol,
    args.exitTokenUniverse,
    args.hasExitDetails,
    args.isExitDetailsLoading,
    args.walletAddress,
    args.walletChainType,
    args.walletNetwork,
    clearQuoteState,
  ])

  return {
    quotePreview,
    skippedLegs,
    error,
    errorMessage: error?.message ?? null,
    isLoading,
    reset,
  }
}
