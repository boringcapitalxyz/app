import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { isTerminalOrderStatus } from '../lib/orderStatus'

import type { Order } from '@/shared/domain/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { presentAppError } from '@/client/ui/state/errorPresenter'

export type PreparedOrderLifecycleStartResult =
  | { ok: true; order: Order }
  | { ok: false; error: PresentedAppError; errorMessage: string }

export type PreparedOrderLifecyclePhase =
  | 'IDLE'
  | 'SUBMITTING'
  | 'TRACKING'
  | 'TERMINAL'

type UsePreparedOrderLifecycleArgs = {
  onSuccess?: (order: Order) => void | Promise<void>
}

export function usePreparedOrderLifecycle(args: UsePreparedOrderLifecycleArgs) {
  const trpc = useTRPC()
  const onSuccess = args.onSuccess
  const [orderId, setOrderId] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<PresentedAppError | null>(null)
  const successHandledOrderIdRef = useRef<string | null>(null)

  const orderSnapshotQuery = useQuery({
    ...trpc.orders.getPersistedSnapshot.queryOptions({
      orderId: orderId ?? 'missing',
    }),
    enabled: Boolean(orderId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && isTerminalOrderStatus(status) ? false : 2_000
    },
  })

  const order = orderSnapshotQuery.data ?? null
  const status = order?.status ?? null

  const phase = useMemo<PreparedOrderLifecyclePhase>(() => {
    if (isSubmitting) return 'SUBMITTING'
    if (!orderId) return 'IDLE'
    if (status && isTerminalOrderStatus(status)) return 'TERMINAL'
    return 'TRACKING'
  }, [isSubmitting, orderId, status])

  useEffect(() => {
    if (!order) return
    if (order.status !== 'SUCCESS') return
    if (successHandledOrderIdRef.current === order.id) return

    successHandledOrderIdRef.current = order.id
    void onSuccess?.(order)
  }, [onSuccess, order])

  const start = useCallback(
    async (
      runPreparedExecution: () => Promise<Order>,
    ): Promise<PreparedOrderLifecycleStartResult> => {
      if (isSubmitting) {
        const error = presentAppError(
          createClientAppError({
            domain: 'ORDER',
            reason: 'ALREADY_IN_PROGRESS',
            userMessage: 'Order submission is already in progress.',
          }),
        )
        return {
          ok: false,
          error,
          errorMessage: error.message,
        }
      }

      setSubmitError(null)
      setIsSubmitting(true)
      setOrderId(null)
      successHandledOrderIdRef.current = null

      try {
        const createdOrder = await runPreparedExecution()
        setOrderId(createdOrder.id)
        return { ok: true, order: createdOrder }
      } catch (err) {
        const error = presentAppError(err)
        setSubmitError(error)
        return { ok: false, error, errorMessage: error.message }
      } finally {
        setIsSubmitting(false)
      }
    },
    [isSubmitting],
  )

  const reset = useCallback(() => {
    setOrderId(null)
    setIsSubmitting(false)
    setSubmitError(null)
    successHandledOrderIdRef.current = null
  }, [])

  const orderSnapshotError = useMemo(
    () =>
      orderSnapshotQuery.error
        ? presentAppError(orderSnapshotQuery.error)
        : null,
    [orderSnapshotQuery.error],
  )

  const error = useMemo(
    () => submitError ?? orderSnapshotError,
    [orderSnapshotError, submitError],
  )

  const errorMessage = error?.message ?? null

  const isDismissLocked = useMemo(() => {
    if (phase === 'SUBMITTING') return true
    if (phase === 'TRACKING') return true
    return false
  }, [phase])

  return {
    phase,
    orderId,
    order,
    status: status,
    updatedAt: order?.updatedAt ?? null,
    isRefreshing: orderSnapshotQuery.isFetching,
    error,
    errorMessage,
    isDismissLocked,
    start,
    reset,
  }
}
