import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import type { RebalancePreviewResult } from '@/server/services/orderLifecycle'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { presentAppError } from '@/client/ui/state/errorPresenter'

type UseRebalancePreviewArgs = {
  investmentId: string | null
  isOpen: boolean
  isEligible: boolean
  slippageBps?: number
  refreshKey?: string | number
}

export function useRebalancePreview(args: UseRebalancePreviewArgs): {
  preview: RebalancePreviewResult | null
  errorMessage: string | null
  isLoading: boolean
  reset: () => void
} {
  const trpc = useTRPC()
  const previewMutation = useMutation({
    ...trpc.orders.previewRebalance.mutationOptions(),
  })
  const previewMutateAsyncRef = useLatestRef(previewMutation.mutateAsync)
  const previewResetRef = useLatestRef(previewMutation.reset)

  const [preview, setPreview] = useState<RebalancePreviewResult | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const requestKeyRef = useRef<string | null>(null)

  const reset = useCallback(() => {
    requestKeyRef.current = null
    setPreview(null)
    setErrorMessage(null)
    setIsLoading(false)
    previewResetRef.current()
  }, [previewResetRef])

  useEffect(() => {
    if (!args.isOpen || !args.investmentId || !args.isEligible) {
      reset()
      return
    }

    const requestKey = [
      args.investmentId,
      String(args.slippageBps ?? 50),
      String(args.refreshKey ?? ''),
    ].join('|')
    if (requestKeyRef.current === requestKey) return
    requestKeyRef.current = requestKey

    let cancelled = false
    setIsLoading(true)
    setErrorMessage(null)

    previewMutateAsyncRef
      .current({
        investmentId: args.investmentId,
        slippageBps: args.slippageBps ?? 50,
      })
      .then((result) => {
        if (cancelled) return
        setPreview(result)
        setErrorMessage(null)
      })
      .catch((err) => {
        if (cancelled) return
        setPreview(null)
        setErrorMessage(presentAppError(err).message)
      })
      .finally(() => {
        if (cancelled) return
        setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    args.investmentId,
    args.isEligible,
    args.isOpen,
    args.refreshKey,
    args.slippageBps,
    previewMutateAsyncRef,
    reset,
  ])

  return {
    preview,
    errorMessage,
    isLoading,
    reset,
  }
}
