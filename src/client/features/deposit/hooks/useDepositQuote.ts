import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'

import type { ChainType } from '@/client/integrations/wallet'
import type { DepositType } from '@/client/features/deposit/types'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import {
  evmAddressToIntentsAccountId,
  solanaAddressToHex,
} from '@/client/integrations/wallet/shared/addressConversion'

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

function deriveIntentsAccountId(state: {
  chainType?: ChainType
  address?: string
}): string | null {
  const chainType = state.chainType
  const address = state.address
  if (!chainType || !address) return null
  if (chainType === 'near') return address
  if (chainType === 'evm') return evmAddressToIntentsAccountId(address)
  if (chainType === 'solana') return solanaAddressToHex(address)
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
    if (!originAssetId || !destinationAssetId || !amount) return

    const fundingChainType = chainSlugToWalletChainType(originChainSlug)

    const fundingWalletAddress =
      depositType === 'ORIGIN_CHAIN' && fundingChainType
        ? wallet.statesByChain[fundingChainType]?.address
        : undefined

    const intentsAccountId =
      depositType === 'INTENTS'
        ? wallet.statesByChain.near?.address
        : (deriveIntentsAccountId({
            chainType: fundingChainType ?? wallet.state.chainType,
            address:
              fundingWalletAddress ??
              wallet.statesByChain.near?.address ??
              wallet.state.address,
          }) ?? undefined)

    quoteMutation.mutate({
      originAssetId,
      destinationAssetId,
      amount,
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
