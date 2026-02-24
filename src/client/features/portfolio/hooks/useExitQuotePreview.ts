import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { pickExitToTokenId } from '../components/exitRoutes'
import { isSupportedOrderChainType } from './useExitEligibility'
import type {
  ExitSkippedLeg,
  ExitToSymbol,
} from '../components/ExitInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'

type UseExitQuotePreviewArgs = {
  exitInvestmentId: string | null
  exitInvestmentStatus: InvestmentRow['status'] | null
  exitQuoteSymbol: ExitToSymbol
  exitTokenUniverse: Array<DepositToken>
  walletAddress: string | undefined
  walletChainType: ChainType | undefined
  walletNetwork: string | undefined
  isExitDetailsLoading: boolean
  hasExitDetails: boolean
  exitDetailsPendingOrderId: string | null
  exitDetailsStatus: InvestmentRow['status'] | null
  exitOpenOrderStatus: string | null
  exitDetailsUpdatedAt: number
}

export function useExitQuotePreview(args: UseExitQuotePreviewArgs): {
  quotePreview: QuotePreview | null
  skippedLegs: Array<ExitSkippedLeg>
  errorMessage: string | null
  isLoading: boolean
  reset: () => void
} {
  const trpc = useTRPC()
  const previewOrderMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const [quotePreview, setQuotePreview] = useState<QuotePreview | null>(null)
  const [skippedLegs, setSkippedLegs] = useState<Array<ExitSkippedLeg>>([])
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const previewOrderMutateAsyncRef = useRef(previewOrderMutation.mutateAsync)
  previewOrderMutateAsyncRef.current = previewOrderMutation.mutateAsync

  const previewOrderResetRef = useRef(previewOrderMutation.reset)
  previewOrderResetRef.current = previewOrderMutation.reset

  const lastExitQuoteRequestKeyRef = useRef<string | null>(null)

  const clearQuoteState = useCallback((nextIsLoading: boolean) => {
    setQuotePreview((prev) => (prev === null ? prev : null))
    setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
    setErrorMessage((prev) => (prev === null ? prev : null))
    setIsLoading((prev) => (prev === nextIsLoading ? prev : nextIsLoading))
  }, [])

  const reset = useCallback(() => {
    lastExitQuoteRequestKeyRef.current = null
    clearQuoteState(false)
    previewOrderResetRef.current()
  }, [clearQuoteState])

  useEffect(() => {
    const exitInvestmentId = args.exitInvestmentId
    if (!exitInvestmentId || args.exitInvestmentStatus === 'OPEN') {
      lastExitQuoteRequestKeyRef.current = null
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
      lastExitQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    const exitToTokenId = pickExitToTokenId({
      tokens: args.exitTokenUniverse,
      exitToSymbol: args.exitQuoteSymbol,
      walletChainType: walletChain,
      walletNetwork: args.walletNetwork,
    })
    if (!exitToTokenId) {
      lastExitQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    if (args.isExitDetailsLoading) {
      lastExitQuoteRequestKeyRef.current = null
      clearQuoteState(true)
      return
    }
    if (!args.hasExitDetails) {
      lastExitQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    if (
      args.exitDetailsPendingOrderId ||
      args.exitDetailsStatus !== 'RUNNING' ||
      args.exitOpenOrderStatus !== 'SUCCESS'
    ) {
      lastExitQuoteRequestKeyRef.current = null
      clearQuoteState(false)
      return
    }

    const previewRequestKey = [
      exitInvestmentId,
      args.exitQuoteSymbol,
      exitToTokenId,
      walletAddress,
      walletChain,
      args.walletNetwork ?? '',
      String(args.exitDetailsUpdatedAt),
    ].join('|')
    if (lastExitQuoteRequestKeyRef.current === previewRequestKey) {
      return
    }
    lastExitQuoteRequestKeyRef.current = previewRequestKey

    let cancelled = false
    setIsLoading((prev) => (prev ? prev : true))
    setErrorMessage((prev) => (prev === null ? prev : null))

    previewOrderMutateAsyncRef
      .current({
        kind: 'EXIT',
        investmentId: exitInvestmentId,
        exitToTokenId,
        slippageBps: 50,
        userAddress: walletAddress,
        userChainType: walletChain,
      })
      .then((previewResult) => {
        if (cancelled) return
        if (previewResult.kind !== 'EXIT') {
          setQuotePreview((prev) => (prev === null ? prev : null))
          setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
          setErrorMessage('Unexpected preview response kind.')
          return
        }

        setQuotePreview(previewResult.quotePreview)
        setSkippedLegs(previewResult.skippedLegs)
        setErrorMessage(null)
      })
      .catch((err) => {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        setQuotePreview((prev) => (prev === null ? prev : null))
        setSkippedLegs((prev) => (prev.length === 0 ? prev : []))
        setErrorMessage(msg)
      })
      .finally(() => {
        if (cancelled) return
        setIsLoading((prev) => (prev ? false : prev))
      })

    return () => {
      cancelled = true
    }
  }, [
    args.exitDetailsPendingOrderId,
    args.exitDetailsStatus,
    args.exitDetailsUpdatedAt,
    args.exitInvestmentId,
    args.exitInvestmentStatus,
    args.exitOpenOrderStatus,
    args.exitQuoteSymbol,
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
    errorMessage,
    isLoading,
    reset,
  }
}
