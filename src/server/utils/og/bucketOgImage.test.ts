import { describe, expect, it } from 'vitest'

import { renderBucketOgPng } from './bucketOgImage'

function expectPngSignature(bytes: Uint8Array) {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(Array.from(bytes.slice(0, 8))).toEqual([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])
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

    expect(png.length).toBeGreaterThan(10_000)
    expectPngSignature(png)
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
})
