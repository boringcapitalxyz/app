export const BUCKET_COMPONENT_TOKEN_IDS = [
  'nep141:btc.omft.near',
  'nep141:eth.omft.near',
  'nep141:wrap.near',
  'nep141:token.sweat',
  'nep141:aurora',
  'nep141:zec.omft.near',
  'nep141:sol.omft.near',
  'nep141:xrp.omft.near',
  'nep141:aptos.omft.near',
  'nep141:arb-0x912ce59144191c1204e64559fe8253a0e49e6548.omft.near',
  'nep141:tron.omft.near',
  'nep141:pol.omft.near',
  'nep141:doge.omft.near',
  'nep141:eth-0x6982508145454ce325ddbe47a25d4ec3d2311933.omft.near',
  'nep141:token.rhealab.near',
  'nep141:token.0xshitzu.near',
  'nep141:blackdragon.tkn.near',
  'nep245:v2_1.omni.hot.tg:10_vlaist9kfugkpw5cd3vssynybo7',
  'nep245:v2_1.omni.hot.tg:1100_111bzqbb5v7ahlypmdws8ujgqv24kaapxtwyvwu2kxbbfqu6nxrcz',
  'nep245:v2_1.omni.hot.tg:43114_11111111111111111111',
] as const satisfies readonly [string, ...Array<string>]

export type BucketComponentTokenId = (typeof BUCKET_COMPONENT_TOKEN_IDS)[number]

export const BUCKET_COMPONENT_TOKEN_OPTIONS = [
  { id: 'nep141:btc.omft.near', symbol: 'BTC' },
  { id: 'nep141:eth.omft.near', symbol: 'ETH' },
  { id: 'nep141:wrap.near', symbol: 'wNEAR' },
  { id: 'nep141:token.sweat', symbol: 'SWEAT' },
  { id: 'nep141:aurora', symbol: 'AURORA' },
  { id: 'nep141:zec.omft.near', symbol: 'ZEC' },
  { id: 'nep141:sol.omft.near', symbol: 'SOL' },
  { id: 'nep141:xrp.omft.near', symbol: 'XRP' },
  { id: 'nep141:aptos.omft.near', symbol: 'APT' },
  {
    id: 'nep141:arb-0x912ce59144191c1204e64559fe8253a0e49e6548.omft.near',
    symbol: 'ARB',
  },
  { id: 'nep141:tron.omft.near', symbol: 'TRX' },
  { id: 'nep141:pol.omft.near', symbol: 'POL' },
  { id: 'nep141:doge.omft.near', symbol: 'DOGE' },
  {
    id: 'nep141:eth-0x6982508145454ce325ddbe47a25d4ec3d2311933.omft.near',
    symbol: 'PEPE',
  },
  { id: 'nep141:token.rhealab.near', symbol: 'RHEA' },
  { id: 'nep141:token.0xshitzu.near', symbol: 'SHITZU' },
  { id: 'nep141:blackdragon.tkn.near', symbol: 'BLACKDRAGON' },
  {
    id: 'nep245:v2_1.omni.hot.tg:10_vlaist9kfugkpw5cd3vssynybo7',
    symbol: 'OP',
  },
  {
    id: 'nep245:v2_1.omni.hot.tg:1100_111bzqbb5v7ahlypmdws8ujgqv24kaapxtwyvwu2kxbbfqu6nxrcz',
    symbol: 'XLM',
  },
  {
    id: 'nep245:v2_1.omni.hot.tg:43114_11111111111111111111',
    symbol: 'AVAX',
  },
] as const satisfies ReadonlyArray<{
  id: BucketComponentTokenId
  symbol: string
}>
