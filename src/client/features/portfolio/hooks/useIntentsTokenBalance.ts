import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { WalletState } from '@/client/integrations/wallet'
import type {PresentedAppError} from '@/client/ui/state/errorPresenter';
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import {
  
  presentAppError
} from '@/client/ui/state/errorPresenter'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

export function useIntentsTokenBalance(args?: {
  walletState?: WalletState | null
  tokenId?: string | null
}): {
  intentsAccountId: string | null
  balance: string | null
  isLoading: boolean
  error: PresentedAppError | null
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

  const error = !intentsAccountId
    ? null
    : query.isError
      ? presentAppError(query.error)
      : query.data?.error
        ? presentAppError(query.data.error)
        : null

  return {
    intentsAccountId,
    balance: query.data?.balance ?? null,
    isLoading: query.isPending,
    error,
    errorMessage: error?.message ?? null,
    refetch,
  }
}
