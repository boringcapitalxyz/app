const CHAIN_LABEL_BY_SLUG: Record<string, string> = {
  near: 'NEAR',
  eth: 'Ethereum',
  base: 'Base',
  arb: 'Arbitrum',
  op: 'Optimism',
  sol: 'Solana',
  btc: 'Bitcoin',
  bitcoin: 'Bitcoin',
  tron: 'Tron',
  ton: 'TON',
  stellar: 'Stellar',
  bsc: 'BSC',
  avax: 'Avalanche',
  pol: 'Polygon',
  polygon: 'Polygon',
  arbitrum: 'Arbitrum',
  optimism: 'Optimism',
  avalanche: 'Avalanche',
}

export function getChainLabelFromSlug(slug: string): string {
  const key = slug.trim().toLowerCase()
  if (!key) return 'UNKNOWN'
  return CHAIN_LABEL_BY_SLUG[key] ?? key.toUpperCase()
}

export function getChainSlugFromAssetId(assetId: string): string | null {
  if (!assetId) return null

  if (assetId.startsWith('1cs_v1:')) {
    const slug = assetId.split(':')[1]
    return slug ? slug.toLowerCase() : null
  }

  // Omni/bridged assets on NEAR often encode their origin chain as `nep141:<chain>-...`.
  // Example: `nep141:sol-<mintHash>.omft.near` or `nep141:eth-0x....omft.near`.
  const omni = assetId.match(/^nep141:(?<chain>[a-z0-9]+)-/i)?.groups as
    | { chain?: string }
    | undefined
  if (omni?.chain) {
    return omni.chain.trim().toLowerCase()
  }

  if (
    assetId === 'near' ||
    assetId.startsWith('nep141:') ||
    assetId.startsWith('nep245:')
  ) {
    return 'near'
  }

  return null
}

export function getChainLabelFromAssetId(assetId: string): string {
  const slug = getChainSlugFromAssetId(assetId)
  if (!slug) return 'UNKNOWN'
  return getChainLabelFromSlug(slug)
}

export function formatTokenSymbolWithChain(token: {
  id: string
  symbol: string
}): string {
  return `${token.symbol} (${getChainLabelFromAssetId(token.id)})`
}
