import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { DepositToken } from '@/client/features/deposit'
import type { WalletState } from '@/client/integrations/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

export function useIntentsBalances(args?: {
  walletState?: WalletState | null
  additionalTokenIds?: Array<string>
}): {
  intentsAccountId: string | null
  tokens: Array<DepositToken>
  balancesByTokenId: Record<string, string>
  errors: Array<{ tokenId: string; message: string }>
  isLoading: boolean
  errorMessage: string | null
  refetch: () => Promise<void>
} {
  const trpc = useTRPC()
  const wallet = useWallet()

  const walletState = args?.walletState ?? wallet.state

  const intentsAccountId = useMemo(
    () => deriveIntentsUserId(walletState),
    [walletState],
  )

  const tokensQuery = useQuery(trpc.deposit.tokens.queryOptions())
  const tokens = (tokensQuery.data ?? []) as Array<DepositToken>

  const tokenIds = useMemo(() => {
    const extraTokenIds = (args?.additionalTokenIds ?? []).filter(Boolean)
    const depositTokenIds = tokens.map((t) => t.id).filter(Boolean)

    const out: Array<string> = []
    const seen = new Set<string>()

    const push = (id: string) => {
      if (out.length >= 50) return
      if (seen.has(id)) return
      seen.add(id)
      out.push(id)
    }

    for (const id of extraTokenIds) push(id)
    for (const id of depositTokenIds) push(id)

    return out
  }, [args?.additionalTokenIds, tokens])

  const balancesQuery = useQuery({
    ...trpc.wallet.getIntentsTokenBalances.queryOptions({
      intentsAccountId: intentsAccountId ?? 'missing',
      tokenIds: tokenIds.length > 0 ? tokenIds : ['missing'],
    }),
    enabled: Boolean(intentsAccountId) && tokenIds.length > 0,
  })

  const refetch = useCallback(async () => {
    await tokensQuery.refetch()
    if (!intentsAccountId) return
    if (tokenIds.length === 0) return
    await balancesQuery.refetch()
  }, [balancesQuery, intentsAccountId, tokenIds.length, tokensQuery])

  const errorMessage = !intentsAccountId
    ? null
    : tokensQuery.isError
      ? tokensQuery.error.message
      : balancesQuery.isError
        ? balancesQuery.error.message
        : null

  return {
    intentsAccountId,
    tokens,
    balancesByTokenId: balancesQuery.data?.balances ?? {},
    errors: balancesQuery.data?.errors ?? [],
    isLoading: tokensQuery.isLoading || balancesQuery.isLoading,
    errorMessage,
    refetch,
  }
}
