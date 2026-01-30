import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { DepositQuote, DepositStatus } from '../types'

import { useTRPC } from '@/client/integrations/trpc/react'

export function useDepositStatus(quote: DepositQuote | null) {
  const trpc = useTRPC()

  const [status, setStatus] = useState<DepositStatus | null>(null)

  useEffect(() => {
    setStatus(null)
  }, [quote])

  const statusQuery = useQuery({
    ...trpc.deposit.status.queryOptions({
      depositAddress: quote?.depositAddress ?? 'demo',
      depositMemo: quote?.depositMemo,
    }),
    enabled: false,
  })

  const resetStatus = useCallback(() => setStatus(null), [])

  const refreshStatus = useCallback(async () => {
    if (!quote) return
    try {
      const res = await statusQuery.refetch()
      if (res.data) setStatus(res.data)
    } catch {
      // no-op
    }
  }, [quote, statusQuery])

  return { refreshStatus, resetStatus, status, statusQuery }
}
