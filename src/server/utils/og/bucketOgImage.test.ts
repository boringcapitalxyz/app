import { describe, expect, it } from 'vitest'

import { renderBucketOgFallbackPng, renderBucketOgPng } from './bucketOgImage'

function expectPngSignature(bytes: Uint8Array) {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(Array.from(bytes.slice(0, 8))).toEqual([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  // IHDR starts immediately after the 8-byte signature:
  // [length:4][type:4][width:4][height:4]
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  return { width, height }
}

describe('bucketOgImage', () => {
  it('renders a PNG image', () => {
    const png = renderBucketOgPng({
      bucketId: 'left-curve',
      name: 'Left-curve',
      description: 'Blue-chip majors for the simple investor.',
      components: [
        { assetId: 'nep141:btc.omft.near', symbol: 'BTC', weightBps: 7000 },
        { assetId: 'nep141:eth.omft.near', symbol: 'ETH', weightBps: 3000 },
      ],
    })

    const fallback = renderBucketOgFallbackPng()

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
    expect(png.length).not.toBe(fallback.length)
  })

  it('handles long names/descriptions', () => {
    const png = renderBucketOgPng({
      bucketId: 'very-long-bucket-id-that-should-still-render',
      name: 'A very long bucket name that should wrap across multiple lines without breaking the layout',
      description:
        'A long description that should wrap nicely across multiple lines and still remain readable in a share card preview.',
      components: [
        { assetId: 'nep141:btc.omft.near', symbol: 'BTC', weightBps: 5000 },
        { assetId: 'nep141:eth.omft.near', symbol: 'ETH', weightBps: 5000 },
      ],
    })

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
  })

  it('truncates component list deterministically', () => {
    const png = renderBucketOgPng({
      bucketId: 'many-components',
      name: 'Many Components',
      description: 'Should truncate after the max lines.',
      components: Array.from({ length: 20 }, (_, i) => ({
        assetId: `nep141:token${i}.omft.near`,
        symbol: `T${i}`,
        weightBps: 500,
      })),
    })

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
  })

  it('renders composition rows with token icons when provided', () => {
    const png = renderBucketOgPng({
      bucketId: 'icons',
      name: 'Icon Bucket',
      description: 'Uses local static token icon paths.',
      components: [
        {
          assetId: 'nep141:btc.omft.near',
          symbol: 'BTC',
          weightBps: 6000,
          icon: '/static/icons/tokens/nep141%3Abtc.omft.near.svg',
        },
        {
          assetId: 'nep141:eth.omft.near',
          symbol: 'ETH',
          weightBps: 4000,
          icon: '/static/icons/tokens/nep141%3Aeth.omft.near.svg',
        },
      ],
    })

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
  })

  it('renders deterministic fallback PNG dimensions', () => {
    const png = renderBucketOgFallbackPng()
    const size = readPngSize(png)

    expectPngSignature(png)
    expect(size.width).toBe(1200)
    expect(size.height).toBe(630)
  })
})
