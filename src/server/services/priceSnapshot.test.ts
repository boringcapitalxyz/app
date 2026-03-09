import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearCacheForTests } from '@/server/lib/cache'

const {
  coinGeckoCoinsMarketsMock,
  getLatestIntentTokenUsdPricesMock,
  getOneClickTokenListMock,
} = vi.hoisted(() => ({
  coinGeckoCoinsMarketsMock: vi.fn(),
  getLatestIntentTokenUsdPricesMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
}))

vi.mock('@/server/integrations/coingecko', () => ({
  coinGeckoCoinsMarkets: coinGeckoCoinsMarketsMock,
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/intentsPrices', () => ({
  getLatestIntentTokenUsdPrices: getLatestIntentTokenUsdPricesMock,
}))

const BTC_ASSET_ID = 'nep141:btc.omft.near'
const DASH_ASSET_ID = 'nep141:dash.omft.near'
const ETH_ASSET_ID = 'nep141:eth.omft.near'
const DOGE_ASSET_ID = 'nep141:doge.omft.near'

describe('getMarkPriceSnapshotByAssetId', () => {
  beforeEach(() => {
    clearCacheForTests()
    coinGeckoCoinsMarketsMock.mockReset()
    getOneClickTokenListMock.mockReset()
    getLatestIntentTokenUsdPricesMock.mockReset()

    getOneClickTokenListMock.mockResolvedValue([])
    getLatestIntentTokenUsdPricesMock.mockResolvedValue(new Map())
  })

  it('returns deterministic asOf and prices via cache within TTL', async () => {
    const { getMarkPriceSnapshotByAssetId } = await import('./priceSnapshot')

    coinGeckoCoinsMarketsMock.mockResolvedValue([
      {
        id: 'bitcoin',
        current_price: 50_000,
        price_change_percentage_1h_in_currency: 1,
        price_change_percentage_24h_in_currency: 2,
        price_change_percentage_7d_in_currency: 3,
      },
    ])

    const first = await getMarkPriceSnapshotByAssetId({
      assetIds: [BTC_ASSET_ID],
      includeChange: true,
    })
    const second = await getMarkPriceSnapshotByAssetId({
      assetIds: [BTC_ASSET_ID],
      includeChange: true,
    })

    expect(coinGeckoCoinsMarketsMock).toHaveBeenCalledTimes(1)
    expect(first.asOf.getTime()).toBe(second.asOf.getTime())
    expect(first.pricesByAssetId).toEqual(second.pricesByAssetId)
  })

  it('uses fallback order coingecko -> oneclick -> db', async () => {
    const { getMarkPriceSnapshotByAssetId } = await import('./priceSnapshot')

    coinGeckoCoinsMarketsMock.mockResolvedValue([
      {
        id: 'bitcoin',
        current_price: 51_000,
        price_change_percentage_1h_in_currency: 0.5,
        price_change_percentage_24h_in_currency: 3.2,
        price_change_percentage_7d_in_currency: 11.7,
      },
      {
        id: 'dash',
        current_price: 31.69,
        price_change_percentage_1h_in_currency: -0.4,
        price_change_percentage_24h_in_currency: 5.1,
        price_change_percentage_7d_in_currency: -2.3,
      },
    ])

    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: DASH_ASSET_ID,
        decimals: 8,
        blockchain: 'dash',
        symbol: 'DASH',
        price: 31.7,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: ETH_ASSET_ID,
        decimals: 18,
        blockchain: 'near',
        symbol: 'ETH',
        price: 3_200,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getLatestIntentTokenUsdPricesMock.mockResolvedValue(
      new Map([
        [BTC_ASSET_ID, 49_000],
        [DASH_ASSET_ID, 31.6],
        [ETH_ASSET_ID, 3_100],
        [DOGE_ASSET_ID, 0.2],
      ]),
    )

    const snapshot = await getMarkPriceSnapshotByAssetId({
      assetIds: [BTC_ASSET_ID, DASH_ASSET_ID, ETH_ASSET_ID, DOGE_ASSET_ID],
      includeChange: true,
    })

    expect(snapshot.pricesByAssetId[BTC_ASSET_ID]).toEqual({
      assetId: BTC_ASSET_ID,
      priceUsd: 51_000,
      change1hPct: 0.5,
      change24hPct: 3.2,
      change7dPct: 11.7,
      source: 'coingecko',
    })

    expect(snapshot.pricesByAssetId[DASH_ASSET_ID]).toEqual({
      assetId: DASH_ASSET_ID,
      priceUsd: 31.69,
      change1hPct: -0.4,
      change24hPct: 5.1,
      change7dPct: -2.3,
      source: 'coingecko',
    })

    expect(snapshot.pricesByAssetId[ETH_ASSET_ID]).toEqual({
      assetId: ETH_ASSET_ID,
      priceUsd: 3_200,
      source: 'oneclick',
    })

    expect(snapshot.pricesByAssetId[DOGE_ASSET_ID]).toEqual({
      assetId: DOGE_ASSET_ID,
      priceUsd: 0.2,
      source: 'db',
    })
  })
})
