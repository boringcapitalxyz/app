import { ASSET_ID_TO_COINGECKO_ID_GENERATED } from './assetIdToCoingecko.generated'

const ASSET_ID_TO_COINGECKO_ID_MANUAL: Partial<Record<string, string>> = {
  // nep141 tokens
  'nep141:btc.omft.near': 'bitcoin',
  'nep141:eth.omft.near': 'ethereum',
  'nep141:wrap.near': 'near',
  'nep141:token.sweat': 'sweat-economy',
  'nep141:aurora': 'aurora-near',
  'nep141:dash.omft.near': 'dash',
  'nep141:zec.omft.near': 'zcash',
  'nep141:sol.omft.near': 'solana',
  'nep141:xrp.omft.near': 'ripple',
  'nep141:aptos.omft.near': 'aptos',
  'nep141:arb-0x912ce59144191c1204e64559fe8253a0e49e6548.omft.near': 'arbitrum',
  'nep141:tron.omft.near': 'tron',
  'nep141:pol.omft.near': 'matic-network',
  'nep141:doge.omft.near': 'dogecoin',
  'nep141:eth-0x6982508145454ce325ddbe47a25d4ec3d2311933.omft.near': 'pepe',
  'nep141:token.rhealab.near': 'rhea-2',
  'nep141:token.0xshitzu.near': 'shitzu',
  'nep141:blackdragon.tkn.near': 'black-dragon',

  // nep245 multi-tokens
  'nep245:v2_1.omni.hot.tg:10_vlaist9kfugkpw5cd3vssynybo7': 'optimism',
  'nep245:v2_1.omni.hot.tg:1100_111bzqbb5v7ahlypmdws8ujgqv24kaapxtwyvwu2kxbbfqu6nxrcz':
    'stellar',
  'nep245:v2_1.omni.hot.tg:43114_11111111111111111111': 'avalanche-2',
}

export function getCoinGeckoIdForAssetId(assetId: string): string | undefined {
  return (
    ASSET_ID_TO_COINGECKO_ID_MANUAL[assetId] ??
    ASSET_ID_TO_COINGECKO_ID_GENERATED[assetId]
  )
}
