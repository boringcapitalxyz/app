import { useCallback, useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'

import type { DepositToken } from '@/client/features/deposit'
import type { WalletState } from '@/client/integrations/wallet'
import type {PresentedAppError} from '@/client/ui/state/errorPresenter';
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import {
  
  presentAppError
} from '@/client/ui/state/errorPresenter'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

export function useIntentsBalances(args?: {
  walletState?: WalletState | null
  additionalTokenIds?: Array<string>
  tokenSource?: 'deposit' | 'owned'
}): {
  intentsAccountId: string | null
  tokens: Array<DepositToken>
  balancesByTokenId: Record<string, string>
  errors: Array<{ tokenId: string; error: PresentedAppError }>
  isLoading: boolean
  isRefreshing: boolean
  error: PresentedAppError | null
  errorMessage: string | null
  refetch: () => Promise<void>
} {
  const trpc = useTRPC()
  const wallet = useWallet()

  const walletState = args?.walletState ?? wallet.state
  const tokenSource = args?.tokenSource ?? 'deposit'

  const intentsAccountId = useMemo(
    () => deriveIntentsUserId(walletState),
    [walletState],
  )

  const depositTokensQuery = useQuery({
    ...trpc.deposit.tokens.queryOptions(),
    enabled: tokenSource === 'deposit',
  })
  const depositTokens = (depositTokensQuery.data ?? []) as Array<DepositToken>

  const ownedTokenIdsQuery = useQuery({
    ...trpc.wallet.getIntentsOwnedTokenIds.queryOptions({
      intentsAccountId: intentsAccountId ?? 'missing',
      limit: 500,
    }),
    enabled: tokenSource === 'owned' && Boolean(intentsAccountId),
  })

  const tokenIds = useMemo(() => {
    const extraTokenIds = (args?.additionalTokenIds ?? []).filter(Boolean)
    const baseTokenIds =
      tokenSource === 'deposit'
        ? depositTokens.map((t) => t.id).filter(Boolean)
        : (ownedTokenIdsQuery.data?.tokenIds ?? []).filter(Boolean)

    const out: Array<string> = []
    const seen = new Set<string>()

    const push = (id: string) => {
      if (seen.has(id)) return
      seen.add(id)
      out.push(id)
    }

    for (const id of extraTokenIds) push(id)
    for (const id of baseTokenIds) push(id)

    out.sort((a, b) => a.localeCompare(b))
    return out
  }, [
    args?.additionalTokenIds,
    depositTokens,
    ownedTokenIdsQuery.data?.tokenIds,
    tokenSource,
  ])

  const tokensMetaQuery = useQuery({
    ...trpc.wallet.getIntentsTokensMeta.queryOptions({
      tokenIds: tokenIds.length > 0 ? tokenIds : ['missing'],
    }),
    enabled:
      tokenSource === 'owned' &&
      Boolean(intentsAccountId) &&
      tokenIds.length > 0,
  })
  const ownedTokens = (tokensMetaQuery.data?.tokens ??
    []) as Array<DepositToken>
  const tokens = tokenSource === 'deposit' ? depositTokens : ownedTokens

  const tokenIdChunks = useMemo(() => {
    const out: Array<Array<string>> = []
    for (let i = 0; i < tokenIds.length; i += 50) {
      out.push(tokenIds.slice(i, i + 50))
    }
    return out
  }, [tokenIds])

  const balancesQueries = useQueries({
    queries: tokenIdChunks.map((chunk) => ({
      ...trpc.wallet.getIntentsTokenBalances.queryOptions({
        intentsAccountId: intentsAccountId ?? 'missing',
        tokenIds: chunk.length > 0 ? chunk : ['missing'],
      }),
      enabled: Boolean(intentsAccountId) && chunk.length > 0,
    })),
  })

  const balancesByTokenId = useMemo(() => {
    const out: Record<string, string> = {}
    for (const q of balancesQueries) {
      const balances = q.data?.balances
      if (!balances) continue
      Object.assign(out, balances)
    }
    return out
  }, [balancesQueries])

  const errors = useMemo(() => {
    const out: Array<{ tokenId: string; error: PresentedAppError }> = []
    for (const q of balancesQueries) {
      const chunkErrors = q.data?.errors
      if (!chunkErrors?.length) continue
      out.push(
        ...chunkErrors.map((chunkError) => ({
          tokenId: chunkError.tokenId,
          error: presentAppError(chunkError.error),
        })),
      )
    }
    return out
  }, [balancesQueries])

  const refetch = useCallback(async () => {
    if (tokenSource === 'deposit') {
      await depositTokensQuery.refetch()
    } else {
      await ownedTokenIdsQuery.refetch()
      await tokensMetaQuery.refetch()
    }
    if (!intentsAccountId) return
    if (tokenIds.length === 0) return
    await Promise.all(balancesQueries.map((q) => q.refetch()))
  }, [
    balancesQueries,
    depositTokensQuery,
    intentsAccountId,
    ownedTokenIdsQuery,
    tokenIds.length,
    tokenSource,
    tokensMetaQuery,
  ])

  const balancesError = useMemo(() => {
    const err = balancesQueries.find((q) => q.isError)?.error
    if (!err) return null
    return presentAppError(err)
  }, [balancesQueries])

  const error = useMemo(() => {
    if (!intentsAccountId) return null

    if (tokenSource === 'deposit') {
      if (depositTokensQuery.isError)
        return presentAppError(depositTokensQuery.error)
      return balancesError
    }

    if (ownedTokenIdsQuery.isError) {
      return presentAppError(ownedTokenIdsQuery.error)
    }

    if (tokensMetaQuery.isError) {
      return presentAppError(tokensMetaQuery.error)
    }

    return balancesError
  }, [
    balancesError,
    depositTokensQuery.error,
    depositTokensQuery.isError,
    intentsAccountId,
    ownedTokenIdsQuery.error,
    ownedTokenIdsQuery.isError,
    tokenSource,
    tokensMetaQuery.error,
    tokensMetaQuery.isError,
  ])

  const errorMessage = error?.message ?? null

  return {
    intentsAccountId,
    tokens,
    balancesByTokenId,
    errors,
    isLoading:
      depositTokensQuery.isLoading ||
      ownedTokenIdsQuery.isLoading ||
      tokensMetaQuery.isLoading ||
      balancesQueries.some((q) => q.isLoading),
    isRefreshing:
      depositTokensQuery.isFetching ||
      ownedTokenIdsQuery.isFetching ||
      tokensMetaQuery.isFetching ||
      balancesQueries.some((q) => q.isFetching),
    error,
    errorMessage,
    refetch,
  }
}
