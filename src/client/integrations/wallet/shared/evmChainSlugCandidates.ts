export const EVM_CHAIN_SLUG_CANDIDATES_BY_ID: Readonly<
  Record<number, Array<string>>
> = {
  1: ['eth'],
  10: ['op', 'optimism'],
  56: ['bsc'],
  100: ['gnosis'],
  137: ['pol', 'polygon'],
  8453: ['base'],
  42161: ['arb', 'arbitrum'],
  43114: ['avax', 'avalanche'],
}
