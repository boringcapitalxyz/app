import { render } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { RouterContextProvider, createRouter } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'

import { BasketCard } from './BasketCard'
import type { ReactElement } from 'react'

import type { Basket } from '@/shared/domain/types'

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

describe('BasketCard', () => {
  it('renders token icons with object-contain styling (like CreateBasketDialog)', () => {
    const basket: Basket = {
      id: 'b1',
      name: 'Test Basket',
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

    const { container } = renderWithRouter(<BasketCard basket={basket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
    expect(imgs[0].className).toContain('object-contain')
    expect(imgs[0].className).toContain('shrink-0')
    expect(imgs[0].className).not.toContain('rounded-full')
  })

  it('renders no placeholder when a token icon is missing', () => {
    const basket: Basket = {
      id: 'b1',
      name: 'Test Basket',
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

    const { container } = renderWithRouter(<BasketCard basket={basket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
  })
})
