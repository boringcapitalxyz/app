import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'

import type { ChainType } from '@/client/integrations/wallet'
import type { DepositType } from '@/client/features/deposit/types'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

type OneClickChainSlug =
  | 'near'
  | 'sol'
  | 'eth'
  | 'base'
  | 'arb'
  | 'op'
  | 'bsc'
  | 'pol'
  | 'avax'
  | 'gnosis'

const EVM_ONECLICK_CHAINS: ReadonlySet<string> = new Set([
  'eth',
  'base',
  'arb',
  'op',
  'bsc',
  'pol',
  'avax',
  'gnosis',
] satisfies ReadonlyArray<OneClickChainSlug>)

function chainSlugToWalletChainType(chainSlug: string): ChainType | null {
  const slug = chainSlug.trim().toLowerCase()
  if (slug === 'near') return 'near'
  if (slug === 'sol') return 'solana'
  if (EVM_ONECLICK_CHAINS.has(slug)) return 'evm'
  return null
}

export function useDepositQuote({
  amount,
  depositType,
  destinationAssetId,
  onQuoteSuccess,
  originAssetId,
  originChainSlug,
}: {
  originAssetId: string
  originChainSlug: string
  destinationAssetId: string
  amount: string
  depositType: DepositType
  onQuoteSuccess: () => void
}) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const quoteMutation = useMutation({
    ...trpc.deposit.quote.mutationOptions(),
    onSuccess: () => onQuoteSuccess(),
  })

  const buildInput = useCallback(() => {
    if (!originAssetId || !destinationAssetId) return null

    const normalizedAmount = amount.trim()
    if (!normalizedAmount) return null
    const fundingChainType = chainSlugToWalletChainType(originChainSlug)

    const fundingWalletAddress =
      depositType === 'ORIGIN_CHAIN' && fundingChainType
        ? wallet.statesByChain[fundingChainType]?.address
        : undefined

    const intentsAccountId =
      depositType === 'INTENTS'
        ? (deriveIntentsUserId({
            chainType: 'near',
            address: wallet.statesByChain.near?.address,
          }) ?? undefined)
        : (deriveIntentsUserId({
            chainType: wallet.state.chainType,
            address: wallet.state.address,
          }) ?? undefined)

    return {
      originAssetId,
      destinationAssetId,
      amount: normalizedAmount,
      slippageBps: 50,
      intentsAccountId,
      depositType,
      fundingWalletAddress,
    }
  }, [
    amount,
    depositType,
    destinationAssetId,
    originAssetId,
    originChainSlug,
    wallet.state.address,
    wallet.state.chainType,
    wallet.statesByChain,
  ])

  const requestQuote = useCallback(() => {
    const input = buildInput()
    if (!input) return
    quoteMutation.mutate(input)
  }, [buildInput, quoteMutation])

  const requestQuoteAsync = useCallback(async () => {
    const input = buildInput()
    if (!input) return null
    return await quoteMutation.mutateAsync(input)
  }, [buildInput, quoteMutation])

  return { quoteMutation, requestQuote, requestQuoteAsync }
}
