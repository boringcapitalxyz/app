import type { DepositToken } from '@/client/features/deposit'
import type { WalletState } from '@/client/integrations/wallet/context'
import type { CloseSymbolOption, CloseToSymbol } from './CloseInvestmentDialog'
import { EVM_CHAIN_SLUG_CANDIDATES_BY_ID } from '@/client/integrations/wallet/shared/evmChainSlugCandidates'
import { normalizeSymbol } from '@/client/ui/lib/tokenSymbolOptions'

function normalizeBlockchain(blockchain: string): string {
  return blockchain.trim().toLowerCase()
}

function preferredCloseBlockchainCandidatesFromWallet(args: {
  chainType: WalletState['chainType']
  network: WalletState['network']
}): Array<string> {
  const chainType = args.chainType
  if (chainType === 'near') return ['near']
  if (chainType === 'solana') return ['sol']
  if (chainType !== 'evm') return []

  const network = args.network?.trim().toLowerCase() ?? ''
  if (network === 'eth') return ['eth']

  const chainIdMatch = network.match(/^eth:(\d+)$/)
  if (!chainIdMatch) return ['eth']

  const chainId = Number(chainIdMatch[1])
  return EVM_CHAIN_SLUG_CANDIDATES_BY_ID[chainId] ?? ['eth']
}

export function buildCloseSymbolOptions(
  tokens: Array<DepositToken>,
): Array<CloseSymbolOption> {
  const bySymbol = new Map<CloseToSymbol, { icon?: string }>()

  for (const token of tokens) {
    const symbol = normalizeSymbol(token.symbol)
    if (symbol !== 'USDC' && symbol !== 'USDT') continue

    const typedSymbol = symbol as CloseToSymbol
    const icon = token.icon?.trim() || undefined
    const prev = bySymbol.get(typedSymbol)
    if (!prev) {
      bySymbol.set(typedSymbol, { icon })
      continue
    }
    if (!prev.icon && icon) prev.icon = icon
  }

  const out = Array.from(bySymbol.entries()).map(([symbol, meta]) => ({
    symbol,
    icon: meta.icon,
  }))

  out.sort((a, b) => {
    if (a.symbol === b.symbol) return 0
    if (a.symbol === 'USDC') return -1
    if (b.symbol === 'USDC') return 1
    return a.symbol.localeCompare(b.symbol)
  })

  return out
}

export function pickCloseToTokenId(args: {
  tokens: Array<DepositToken>
  closeToSymbol: CloseToSymbol
  walletChainType: WalletState['chainType']
  walletNetwork: WalletState['network']
}): string | null {
  const matches = args.tokens.filter(
    (t) => normalizeSymbol(t.symbol) === args.closeToSymbol,
  )
  if (matches.length === 0) return null

  const preferredBlockchains = preferredCloseBlockchainCandidatesFromWallet({
    chainType: args.walletChainType,
    network: args.walletNetwork,
  })
  for (const preferred of preferredBlockchains) {
    const sameChain = matches.find(
      (t) => normalizeBlockchain(t.blockchain) === preferred,
    )
    if (sameChain) return sameChain.id
  }

  const near = matches.find((t) => normalizeBlockchain(t.blockchain) === 'near')
  if (near) return near.id

  return matches[0]?.id ?? null
}
