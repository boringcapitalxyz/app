import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { InvestmentHoldingsSnapshot } from './investmentHoldings'
import type { Investment } from '@/shared/domain/types'

const {
  ensureV2TokenRegistryFreshMock,
  getBucketByIdMock,
  getInvestmentByIdMock,
  getInvestmentHoldingsMock,
  getMarkPriceSnapshotByAssetIdMock,
  getTokenDisplayByAssetIdsMock,
  getV2TokenRegistryByIdsMock,
} = vi.hoisted(() => ({
  ensureV2TokenRegistryFreshMock: vi.fn(),
  getBucketByIdMock: vi.fn(),
  getInvestmentByIdMock: vi.fn(),
  getInvestmentHoldingsMock: vi.fn(),
  getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
  getV2TokenRegistryByIdsMock: vi.fn(),
}))

vi.mock('@/server/store/buckets', () => ({
  getBucketById: getBucketByIdMock,
}))

vi.mock('@/server/store/investments', () => ({
  getInvestmentById: getInvestmentByIdMock,
}))

vi.mock('@/server/services/investmentHoldings', () => ({
  getInvestmentHoldings: getInvestmentHoldingsMock,
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

vi.mock('@/server/services/tokenRegistry', () => ({
  ensureV2TokenRegistryFresh: ensureV2TokenRegistryFreshMock,
  getV2TokenRegistryByIds: getV2TokenRegistryByIdsMock,
}))

const BTC = 'nep141:btc.omft.near'
const ETH = 'nep141:eth.omft.near'
const SOL = 'nep141:sol.omft.near'

function buildInvestment(overrides?: Partial<Investment>): Investment {
  return {
    id: 'investment-plan-1',
    intentsAccountId: 'planner-user.near',
    bucketId: 'left-curve',
    bucketVersion: 1,
    componentsSnapshot: [
      { assetId: BTC, weightBps: 5_000 },
      { assetId: ETH, weightBps: 5_000 },
    ],
    status: 'RUNNING',
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    openOrderId: 'open-order-1',
    ...overrides,
  }
}

function buildHoldingsSnapshot(
  overrides?: Partial<InvestmentHoldingsSnapshot>,
): InvestmentHoldingsSnapshot {
  const holdings = [
    {
      assetId: BTC,
      symbol: 'BTC',
      decimals: 8,
      amountBase: 80000000n,
      amountFormatted: '0.8',
      markPriceUsd: 100,
      valueUsd: 80,
    },
    {
      assetId: ETH,
      symbol: 'ETH',
      decimals: 18,
      amountBase: 2000000000000000000n,
      amountFormatted: '2',
      markPriceUsd: 10,
      valueUsd: 20,
    },
  ] as InvestmentHoldingsSnapshot['holdings']

  return {
    investmentId: 'investment-plan-1',
    asOf: new Date('2026-02-10T00:00:00.000Z'),
    holdings,
    holdingsByAssetId: new Map(
      holdings.map((holding) => [holding.assetId, holding]),
    ),
    totalValueUsd: 100,
    ...overrides,
  }
}

describe('buildRebalancePlan', () => {
  beforeEach(() => {
    ensureV2TokenRegistryFreshMock.mockReset()
    getBucketByIdMock.mockReset()
    getInvestmentByIdMock.mockReset()
    getInvestmentHoldingsMock.mockReset()
    getMarkPriceSnapshotByAssetIdMock.mockReset()
    getTokenDisplayByAssetIdsMock.mockReset()
    getV2TokenRegistryByIdsMock.mockReset()

    ensureV2TokenRegistryFreshMock.mockResolvedValue(undefined)
    getInvestmentByIdMock.mockResolvedValue(buildInvestment())
    getBucketByIdMock.mockResolvedValue({
      bucket: {
        components: [{ assetId: SOL, weightBps: 10_000 }],
      },
    })
    getInvestmentHoldingsMock.mockResolvedValue(buildHoldingsSnapshot())
    getV2TokenRegistryByIdsMock.mockImplementation(
      (assetIds: Array<string>) =>
        new Map(
          assetIds.flatMap((assetId) => {
            if (assetId === BTC) return [[BTC, { symbol: 'BTC', decimals: 8 }]]
            if (assetId === ETH) return [[ETH, { symbol: 'ETH', decimals: 18 }]]
            if (assetId === SOL) return [[SOL, { symbol: 'SOL', decimals: 9 }]]
            return []
          }),
        ),
    )
    getTokenDisplayByAssetIdsMock.mockImplementation(
      (assetIds: Array<string>) =>
        new Map(
          assetIds.flatMap((assetId) => {
            if (assetId === BTC) return [[BTC, { symbol: 'BTC' }]]
            if (assetId === ETH) return [[ETH, { symbol: 'ETH' }]]
            if (assetId === SOL) return [[SOL, { symbol: 'SOL' }]]
            return []
          }),
        ),
    )
    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-02-10T00:00:00.000Z'),
      pricesByAssetId: {
        [BTC]: { assetId: BTC, priceUsd: 100, source: 'coingecko' },
        [ETH]: { assetId: ETH, priceUsd: 10, source: 'coingecko' },
        [SOL]: { assetId: SOL, priceUsd: 1, source: 'coingecko' },
      },
    })
  })

  it('uses the investment snapshot instead of the latest bucket version', async () => {
    const { buildRebalancePlan } = await import('./rebalancePlan')

    const plan = await buildRebalancePlan({
      investmentId: 'investment-plan-1',
    })

    expect(plan.assets.map((asset) => asset.assetId)).toEqual([BTC, ETH])
    expect(plan.totalPortfolioValueUsd).toBe(100)
    expect(plan.totalDriftUsd).toBe(30)
    expect(plan.proposedLegs).toEqual([
      expect.objectContaining({
        originAssetId: BTC,
        destinationAssetId: ETH,
        originSymbol: 'BTC',
        destinationSymbol: 'ETH',
        targetWeightBps: 5_000,
        plannedValueUsd: 30,
        amountInBase: '30000000',
        amountInFormatted: '0.3',
      }),
    ])
    expect(plan.skippedLegs).toEqual([])
  })

  it('reuses a preloaded investment without loading it again', async () => {
    const { buildRebalancePlan } = await import('./rebalancePlan')
    const investment = buildInvestment()

    getInvestmentByIdMock.mockReset()

    const plan = await buildRebalancePlan({ investment })

    expect(getInvestmentByIdMock).not.toHaveBeenCalled()
    expect(plan.investmentId).toBe(investment.id)
    expect(plan.bucketId).toBe(investment.bucketId)
    expect(plan.proposedLegs).toEqual([
      expect.objectContaining({
        originAssetId: BTC,
        destinationAssetId: ETH,
      }),
    ])
  })

  it('returns no legs when drift stays below the configured threshold', async () => {
    getInvestmentHoldingsMock.mockResolvedValue(
      buildHoldingsSnapshot({
        holdings: [
          {
            assetId: BTC,
            symbol: 'BTC',
            decimals: 8,
            amountBase: 51000000n,
            amountFormatted: '0.51',
            markPriceUsd: 100,
            valueUsd: 51,
          },
          {
            assetId: ETH,
            symbol: 'ETH',
            decimals: 18,
            amountBase: 4900000000000000000n,
            amountFormatted: '4.9',
            markPriceUsd: 10,
            valueUsd: 49,
          },
        ],
        holdingsByAssetId: new Map([
          [
            BTC,
            {
              assetId: BTC,
              symbol: 'BTC',
              decimals: 8,
              amountBase: 51000000n,
              amountFormatted: '0.51',
              markPriceUsd: 100,
              valueUsd: 51,
            },
          ],
          [
            ETH,
            {
              assetId: ETH,
              symbol: 'ETH',
              decimals: 18,
              amountBase: 4900000000000000000n,
              amountFormatted: '4.9',
              markPriceUsd: 10,
              valueUsd: 49,
            },
          ],
        ]),
      }),
    )

    const { buildRebalancePlan } = await import('./rebalancePlan')
    const plan = await buildRebalancePlan({
      investmentId: 'investment-plan-1',
    })

    expect(plan.totalDriftUsd).toBe(0)
    expect(plan.proposedLegs).toEqual([])
    expect(plan.totalDriftAddressedUsd).toBe(0)
    expect(plan.residualDriftUsd).toBe(0)
  })
})
