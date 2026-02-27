import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useTRPC } from '@/client/integrations/trpc/react'

const TERMINAL_WITHDRAW_STATUSES = new Set([
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])

export function isWithdrawTerminalStatus(status: string | null): boolean {
  if (!status) return false
  return TERMINAL_WITHDRAW_STATUSES.has(status.trim().toUpperCase())
}

export function useWithdrawStatus(
  statusKey: {
    depositAddress: string
    depositMemo?: string
  } | null,
  pollingEnabled: boolean,
) {
  const trpc = useTRPC()

  const statusQuery = useQuery({
    ...trpc.withdraw.status.queryOptions({
      depositAddress: statusKey?.depositAddress ?? 'missing',
      ...(statusKey?.depositMemo ? { depositMemo: statusKey.depositMemo } : {}),
    }),
    enabled: Boolean(statusKey?.depositAddress),
    refetchInterval:
      pollingEnabled && Boolean(statusKey?.depositAddress) ? 5_000 : false,
  })

  const refreshStatus = useCallback(async () => {
    const result = await statusQuery.refetch()
    return result.data ?? null
  }, [statusQuery])

  const status = statusQuery.data ?? null
  const statusText = status ? status.status.trim().toUpperCase() : null
  const isTerminal = isWithdrawTerminalStatus(statusText)

  return {
    status,
    statusText,
    isTerminal,
    refreshStatus,
    statusQuery,
  }
}
