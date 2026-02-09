import { useCallback, useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'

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
      if (seen.has(id)) return
      seen.add(id)
      out.push(id)
    }

    for (const id of extraTokenIds) push(id)
    for (const id of depositTokenIds) push(id)

    return out
  }, [args?.additionalTokenIds, tokens])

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
    const out: Array<{ tokenId: string; message: string }> = []
    for (const q of balancesQueries) {
      const chunkErrors = q.data?.errors
      if (!chunkErrors?.length) continue
      out.push(...chunkErrors)
    }
    return out
  }, [balancesQueries])

  const refetch = useCallback(async () => {
    await tokensQuery.refetch()
    if (!intentsAccountId) return
    if (tokenIds.length === 0) return
    await Promise.all(balancesQueries.map((q) => q.refetch()))
  }, [balancesQueries, intentsAccountId, tokenIds.length, tokensQuery])

  const balancesErrorMessage = useMemo(() => {
    const err = balancesQueries.find((q) => q.isError)?.error
    if (!err) return null
    return err instanceof Error ? err.message : String(err)
  }, [balancesQueries])

  const errorMessage = !intentsAccountId
    ? null
    : tokensQuery.isError
      ? tokensQuery.error.message
      : balancesErrorMessage

  return {
    intentsAccountId,
    tokens,
    balancesByTokenId,
    errors,
    isLoading:
      tokensQuery.isLoading || balancesQueries.some((q) => q.isLoading),
    errorMessage,
    refetch,
  }
}
