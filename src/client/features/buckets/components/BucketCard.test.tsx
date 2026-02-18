import { render } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { RouterContextProvider, createRouter } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'

import { BucketCard } from './BucketCard'
import type { ReactElement } from 'react'

import type { Bucket } from '@/shared/domain/types'

import { routeTree } from '@/routeTree.gen'

function renderWithRouter(ui: ReactElement) {
  const router = createRouter({
    routeTree,
    context: {
      queryClient: new QueryClient(),
      trpc: {} as any,
    },
  })

  return render(
    <RouterContextProvider router={router}>{ui}</RouterContextProvider>,
  )
}

describe('BucketCard', () => {
  it('renders token icons with object-contain styling (like CreateBucketDialog)', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
      ],
    }

    const { container } = renderWithRouter(<BucketCard bucket={bucket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
    expect(imgs[0].className).toContain('object-contain')
    expect(imgs[0].className).toContain('shrink-0')
    expect(imgs[0].className).not.toContain('rounded-full')
  })

  it('renders no placeholder when a token icon is missing', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
        {
          assetId: 'near:wrap',
          weightBps: 5000,
          token: { symbol: 'WRAP' },
        },
      ],
    }

    const { container } = renderWithRouter(<BucketCard bucket={bucket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
  })
})
