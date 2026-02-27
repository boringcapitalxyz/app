import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { isTerminalOrderStatus } from '../lib/orderStatus'

import type { Order } from '@/shared/domain/types'
import { useTRPC } from '@/client/integrations/trpc/react'

export type PreparedOrderLifecyclePhase =
  | 'IDLE'
  | 'SUBMITTING'
  | 'TRACKING'
  | 'TERMINAL'

type UsePreparedOrderLifecycleArgs = {
  onSuccess?: (order: Order) => void | Promise<void>
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

export function usePreparedOrderLifecycle(args: UsePreparedOrderLifecycleArgs) {
  const trpc = useTRPC()
  const onSuccess = args.onSuccess
  const [orderId, setOrderId] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitErrorMessage, setSubmitErrorMessage] = useState<string | null>(
    null,
  )
  const successHandledOrderIdRef = useRef<string | null>(null)

  const orderStatusQuery = useQuery({
    ...trpc.orders.pollStatus.queryOptions({ orderId: orderId ?? 'missing' }),
    enabled: Boolean(orderId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && isTerminalOrderStatus(status) ? false : 2_000
    },
  })

  const order = orderStatusQuery.data ?? null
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
    ): Promise<Order | null> => {
      if (isSubmitting) return null

      setSubmitErrorMessage(null)
      setIsSubmitting(true)
      setOrderId(null)
      successHandledOrderIdRef.current = null

      try {
        const createdOrder = await runPreparedExecution()
        setOrderId(createdOrder.id)
        return createdOrder
      } catch (err) {
        setSubmitErrorMessage(toErrorMessage(err))
        return null
      } finally {
        setIsSubmitting(false)
      }
    },
    [isSubmitting],
  )

  const reset = useCallback(() => {
    setOrderId(null)
    setIsSubmitting(false)
    setSubmitErrorMessage(null)
    successHandledOrderIdRef.current = null
  }, [])

  const errorMessage = useMemo(() => {
    if (submitErrorMessage) return submitErrorMessage
    if (!orderStatusQuery.error) return null
    return toErrorMessage(orderStatusQuery.error)
  }, [orderStatusQuery.error, submitErrorMessage])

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
    isRefreshing: orderStatusQuery.isFetching,
    errorMessage,
    isDismissLocked,
    start,
    reset,
  }
}
