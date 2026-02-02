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

function parseSlippageBps(raw: string): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 50
  return Math.max(0, Math.min(2000, Math.trunc(n)))
}

export function useDepositQuote({
  amount,
  depositType,
  destinationAssetId,
  onQuoteSuccess,
  originAssetId,
  originChainSlug,
  slippageBps,
}: {
  originAssetId: string
  originChainSlug: string
  destinationAssetId: string
  amount: string
  slippageBps: string
  depositType: DepositType
  onQuoteSuccess: () => void
}) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const quoteMutation = useMutation({
    ...trpc.deposit.quote.mutationOptions(),
    onSuccess: () => onQuoteSuccess(),
  })

  const requestQuote = useCallback(() => {
    if (!originAssetId || !destinationAssetId) return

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
            chainType: fundingChainType ?? wallet.state.chainType,
            address:
              fundingWalletAddress ??
              wallet.statesByChain.near?.address ??
              wallet.state.address,
          }) ?? undefined)

    quoteMutation.mutate({
      originAssetId,
      destinationAssetId,
      ...(amount ? { amount } : {}),
      slippageBps: parseSlippageBps(slippageBps),
      intentsAccountId,
      depositType,
      fundingWalletAddress,
    })
  }, [
    amount,
    depositType,
    destinationAssetId,
    originAssetId,
    originChainSlug,
    quoteMutation,
    slippageBps,
    wallet.state,
    wallet.statesByChain,
  ])

  return { quoteMutation, requestQuote }
}
