import { getChainIconSrcFromSlug as getBaseChainIconSrcFromSlug } from '@/shared/domain/chainIcons'

const CHAIN_SLUG_ALIASES: Record<string, string> = {
  solana: 'sol',
  ethereum: 'eth',
  arbitrum: 'arb',
  optimism: 'op',
  polygon: 'pol',
  avalanche: 'avax',
}

const CHAIN_ABBR_BY_SLUG: Record<string, string> = {
  near: 'NEAR',
  sol: 'SOL',
  eth: 'ETH',
  base: 'BASE',
  arb: 'ARB',
  op: 'OP',
  bsc: 'BSC',
  pol: 'POL',
  avax: 'AVAX',
  gnosis: 'GNO',
  tron: 'TRON',
  stellar: 'XLM',
  btc: 'BTC',
  doge: 'DOGE',
  xrp: 'XRP',
  zec: 'ZEC',
  aptos: 'APT',
}

const SELECTED_CHAIN_ICON_BY_SLUG: Partial<Record<string, string>> = {
  near: '/static/icons/network/near.svg',
  eth: '/static/icons/network/ethereum_white.svg',
  op: '/static/icons/network/optimism_dark.svg',
  gnosis: '/static/icons/network/gnosis_white.svg',
}

function toCanonicalChainSlug(slug: string): string {
  const key = slug.trim().toLowerCase()
  if (!key) return ''
  return CHAIN_SLUG_ALIASES[key] ?? key
}

export function getChainAbbrFromSlug(slug: string): string {
  const key = toCanonicalChainSlug(slug)
  return CHAIN_ABBR_BY_SLUG[key] ?? key.toUpperCase()
}

export function getChainIconSrcFromSlug(
  slug: string,
  options?: {
    selected?: boolean
    fallback?: string | null
  },
): string | null {
  const key = toCanonicalChainSlug(slug)
  if (!key) return null

  if (options?.selected) {
    const selectedIcon = SELECTED_CHAIN_ICON_BY_SLUG[key]
    if (selectedIcon) return selectedIcon
  }

  const icon = getBaseChainIconSrcFromSlug(key)
  if (icon) return icon
  return options?.fallback ?? null
}
