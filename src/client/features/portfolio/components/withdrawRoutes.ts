import type { DepositToken } from '@/client/features/deposit'
import { getChainAbbrFromSlug } from '@/client/ui/lib/chainDisplay'
import { normalizeSymbol } from '@/client/ui/lib/tokenSymbolOptions'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'

export type WithdrawNetworkOption = {
  chainSlug: string
  chainLabel: string
  chainAbbr: string
  tokenId: string
}

export type WithdrawDestinationSelection = {
  destinationAssetId: string
  destinationChain: string
}

function normalizeChainSlug(value: string): string {
  return value.trim().toLowerCase()
}

function pickPreferredTokenId(args: {
  candidates: Array<DepositToken>
  preferredTokenId?: string
}): string | null {
  if (args.preferredTokenId) {
    const exact = args.candidates.find((t) => t.id === args.preferredTokenId)
    if (exact) return exact.id
  }

  const sorted = args.candidates.slice().sort((a, b) => {
    const aIsOneClick = a.id.startsWith('1cs_v1:')
    const bIsOneClick = b.id.startsWith('1cs_v1:')
    if (aIsOneClick !== bIsOneClick) return aIsOneClick ? 1 : -1
    return a.id.localeCompare(b.id)
  })

  return sorted[0]?.id ?? null
}

export function buildWithdrawNetworkOptions(args: {
  tokens: Array<DepositToken>
  originToken: DepositToken
}): Array<WithdrawNetworkOption> {
  const symbol = normalizeSymbol(args.originToken.symbol)
  if (!symbol) return []

  const originChain = normalizeChainSlug(args.originToken.blockchain)
  const byChain = new Map<string, Array<DepositToken>>()

  for (const token of args.tokens) {
    if (normalizeSymbol(token.symbol) !== symbol) continue
    const chain = normalizeChainSlug(token.blockchain)
    if (!chain) continue
    const existing = byChain.get(chain)
    if (existing) {
      existing.push(token)
      continue
    }
    byChain.set(chain, [token])
  }

  if (originChain) {
    const existing = byChain.get(originChain)
    if (existing) {
      if (!existing.some((t) => t.id === args.originToken.id)) {
        existing.push(args.originToken)
      }
    } else {
      byChain.set(originChain, [args.originToken])
    }
  }

  const options = Array.from(byChain.entries())
    .map(([chainSlug, candidates]) => {
      const tokenId = pickPreferredTokenId({
        candidates,
        preferredTokenId:
          chainSlug === originChain ? args.originToken.id : undefined,
      })
      if (!tokenId) return null
      return {
        chainSlug,
        chainLabel: getChainLabelFromSlug(chainSlug),
        chainAbbr: getChainAbbrFromSlug(chainSlug),
        tokenId,
      } satisfies WithdrawNetworkOption
    })
    .filter((option): option is WithdrawNetworkOption => Boolean(option))

  options.sort((a, b) => {
    if (a.chainSlug === originChain && b.chainSlug !== originChain) return -1
    if (b.chainSlug === originChain && a.chainSlug !== originChain) return 1
    return a.chainLabel.localeCompare(b.chainLabel)
  })

  return options
}

export function pickWithdrawDestination(args: {
  options: Array<WithdrawNetworkOption>
  selectedChainSlug: string
}): WithdrawDestinationSelection | null {
  const selected = normalizeChainSlug(args.selectedChainSlug)
  if (!selected) return null
  const match = args.options.find((option) => option.chainSlug === selected)
  if (!match) return null
  return {
    destinationAssetId: match.tokenId,
    destinationChain: match.chainSlug,
  }
}

export function pickWithdrawDestinationTokenId(args: {
  options: Array<WithdrawNetworkOption>
  selectedChainSlug: string
}): string | null {
  return pickWithdrawDestination(args)?.destinationAssetId ?? null
}
