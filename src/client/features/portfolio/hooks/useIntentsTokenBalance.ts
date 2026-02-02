import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { WalletState } from '@/client/integrations/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

export function useIntentsTokenBalance(args?: {
  walletState?: WalletState | null
  tokenId?: string | null
}): {
  intentsAccountId: string | null
  balance: string | null
  isLoading: boolean
  errorMessage: string | null
  refetch: () => Promise<void>
} {
  const trpc = useTRPC()
  const wallet = useWallet()

  const walletState = args?.walletState ?? wallet.state
  const tokenId = args?.tokenId ?? null

  const intentsAccountId = useMemo(
    () => deriveIntentsUserId(walletState),
    [walletState],
  )

  const query = useQuery({
    ...trpc.wallet.getIntentsTokenBalance.queryOptions({
      intentsAccountId: intentsAccountId ?? 'missing',
      tokenId: tokenId ?? 'missing',
    }),
    enabled: Boolean(intentsAccountId) && Boolean(tokenId),
    refetchInterval: 20_000,
  })

  const refetch = useCallback(async () => {
    if (!intentsAccountId) return
    if (!tokenId) return
    await query.refetch()
  }, [intentsAccountId, query, tokenId])

  const errorMessage = !intentsAccountId
    ? null
    : query.isError
      ? query.error.message
      : query.data?.error
        ? query.data.error
        : null

  return {
    intentsAccountId,
    balance: query.data?.balance ?? null,
    isLoading: query.isPending,
    errorMessage,
    refetch,
  }
}
