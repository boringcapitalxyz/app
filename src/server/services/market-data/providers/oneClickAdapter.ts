import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { isOneClickConfigured } from '@/server/utils/oneclick'

export async function getOneClickTokenPrice(
  assetId: string,
): Promise<number | undefined> {
  if (!isOneClickConfigured()) return undefined

  const tokens = await getOneClickTokenList()
  const rec = tokens.find((token) => token.assetId === assetId)
  const price = rec?.price
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return undefined
  }

  return price
}
