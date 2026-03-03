import { describe, expect, it } from 'vitest'

import {
  renderInvestmentOgFallbackPng,
  renderInvestmentOgPng,
} from './investmentOgImage'

function expectPngSignature(bytes: Uint8Array) {
  expect(Array.from(bytes.slice(0, 8))).toEqual([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
  }
}

const baseArgs = {
  investmentId: '00000000-0000-0000-0000-000000000001',
  bucketName: 'Left-curve',
  status: 'RUNNING' as const,
  investedUsd: '10000.00',
  valueUsd: '12340.00',
  pnlUsd: '2340.00',
  pnlPct: '23.40',
  openAt: new Date('2026-01-15T00:00:00.000Z'),
  asOf: new Date('2026-03-02T00:00:00.000Z'),
  components: [
    {
      assetId: 'nep141:btc.omft.near',
      symbol: 'BTC',
      weightBps: 5_000,
      icon: '/static/icons/tokens/nep141%3Abtc.omft.near.svg',
    },
    {
      assetId: 'nep141:eth.omft.near',
      symbol: 'ETH',
      weightBps: 3_000,
      icon: '/static/icons/tokens/nep141%3Aeth.omft.near.svg',
    },
    {
      assetId: 'nep141:sol.omft.near',
      symbol: 'SOL',
      weightBps: 2_000,
    },
  ],
}

describe('investmentOgImage', () => {
  it('renders a PNG image', () => {
    const png = renderInvestmentOgPng(baseArgs)
    const fallback = renderInvestmentOgFallbackPng()

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
    expect(png.length).not.toBe(fallback.length)
  })

  it('renders deterministic fallback PNG dimensions', () => {
    const png = renderInvestmentOgFallbackPng()
    const size = readPngSize(png)

    expectPngSignature(png)
    expect(size.width).toBe(1200)
    expect(size.height).toBe(630)
  })

  it('renders different output for positive vs negative PnL', () => {
    const positive = renderInvestmentOgPng(baseArgs)
    const negative = renderInvestmentOgPng({
      ...baseArgs,
      pnlUsd: '-340.00',
      pnlPct: '-3.40',
    })

    expect(positive.length).toBeGreaterThan(10_000)
    expect(negative.length).toBeGreaterThan(10_000)
    expect(Buffer.from(positive).equals(Buffer.from(negative))).toBe(false)
  })
})
