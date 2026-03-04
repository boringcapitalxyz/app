const NEAR_DIRECT_WITHDRAW_ASSET_IDS = new Set(['nep141:xrp.omft.near'])

export function isNearDirectWithdrawEnabled(assetId: string): boolean {
  return NEAR_DIRECT_WITHDRAW_ASSET_IDS.has(assetId.trim())
}
