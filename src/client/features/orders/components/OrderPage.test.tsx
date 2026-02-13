import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderPage } from './OrderPage'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'

import type { Order } from '@/shared/domain/types'

const { navigateMock, useQueryMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  useQueryMock: vi.fn((_options: unknown) => undefined),
}))
let currentOrder: Order | null = null

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useQuery: (options: unknown) => {
      useQueryMock(options)
      return {
        data: currentOrder,
        isLoading: false,
        error: null,
      }
    },
  }
})

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof ReactRouter>(
    '@tanstack/react-router',
  )

  return {
    ...actual,
    useNavigate: () => navigateMock,
    Link: ({ children, to }: { children: ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  }
})

const trpcMock = {
  orders: {
    pollStatus: {
      queryOptions: ({ orderId }: { orderId: string }) => ({
        queryKey: ['orders.pollStatus', orderId],
        queryFn: () => Promise.resolve(currentOrder),
      }),
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

function buildOrder(overrides?: Partial<Order>): Order {
  return {
    id: 'order-1',
    basketId: 'basket-1',
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    status: 'SUCCESS',
    quote: {
      basketId: 'basket-1',
      fundingTokenId: 'usdc.near',
      kind: 'INVEST',
      spendAmount: '10',
      slippageBps: 50,
      disclaimer: 'Test disclaimer',
      legs: [
        {
          assetId: 'near:usdc',
          weightBps: 10_000,
          spendAmount: '10',
          token: { symbol: 'USDC' },
        },
      ],
    },
    intentsAccountId: 'intents.test.near',
    swapLegs: [
      {
        destinationAssetId: 'near:usdc',
        depositAddress: 'intents.test.near',
        depositType: 'INTENTS',
        amountIn: '10000000',
        amountInFormatted: '10',
        minAmountOut: '9',
        amountOutFormatted: '9',
        status: 'SUCCESS',
      },
    ],
    ...overrides,
  }
}

function hasExactSpanText(node: Element | null, expected: string): boolean {
  if (!node || node.tagName !== 'SPAN') return false
  return node.textContent.replace(/\s+/g, ' ').trim() === expected
}

describe('OrderPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    useQueryMock.mockClear()
    currentOrder = buildOrder()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows a 5-second success countdown and auto-redirects once', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'))

    currentOrder = buildOrder({ id: 'order-success' })

    render(
      <OrderPage
        orderId="order-success"
        enableSuccessCountdownRedirect={true}
      />,
    )

    const redirectMessages = screen.getAllByText((_content, node) =>
      hasExactSpanText(node, 'Redirecting to investment in 5s.'),
    )
    expect(redirectMessages).toHaveLength(1)

    for (let i = 0; i < 4; i += 1) {
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(navigateMock).toHaveBeenCalledTimes(0)
    }

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    act(() => {})

    expect(navigateMock).toHaveBeenCalledTimes(1)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/portfolio/investments/$id',
      params: { id: 'order-success' },
    })
  })

  it('stops polling once order status is success', () => {
    currentOrder = buildOrder({
      id: 'order-success-poll',
      status: 'SUCCESS',
    })

    render(
      <OrderPage
        orderId="order-success-poll"
        enableSuccessCountdownRedirect={false}
      />,
    )

    const lastCall = useQueryMock.mock.calls.at(-1)
    expect(lastCall).toBeDefined()
    if (!lastCall) {
      throw new Error('useQuery was not called')
    }
    const options = lastCall[0] as {
      refetchInterval: (query: {
        state: { data?: { status?: string } }
      }) => number | false
    }
    expect(options.refetchInterval).toBeTypeOf('function')
    expect(
      options.refetchInterval({
        state: { data: { status: 'SUCCESS' } },
      }),
    ).toBe(false)
    expect(
      options.refetchInterval({
        state: { data: { status: 'PROCESSING' } },
      }),
    ).toBe(2_000)
  })

  it('does not render BUCKET link in status header', () => {
    currentOrder = buildOrder({
      id: 'order-processing-no-bucket',
      status: 'PROCESSING',
      swapLegs: [
        {
          destinationAssetId: 'near:usdc',
          depositAddress: 'intents.test.near',
          depositType: 'INTENTS',
          amountIn: '10000000',
          amountInFormatted: '10',
          minAmountOut: '9',
          amountOutFormatted: '9',
          status: 'PROCESSING',
        },
      ],
    })

    render(
      <OrderPage
        orderId="order-processing-no-bucket"
        enableSuccessCountdownRedirect={false}
      />,
    )

    expect(screen.queryByRole('link', { name: 'BUCKET' })).toBeNull()
  })

  it('does not show redirect countdown for successful orders when disabled', () => {
    vi.useFakeTimers()

    currentOrder = buildOrder({
      id: 'order-success-disabled',
      status: 'SUCCESS',
    })

    render(
      <OrderPage
        orderId="order-success-disabled"
        enableSuccessCountdownRedirect={false}
      />,
    )

    expect(screen.queryByText(/Redirecting to investment in/i)).toBeNull()

    act(() => {
      vi.advanceTimersByTime(10_000)
    })

    expect(navigateMock).toHaveBeenCalledTimes(0)
  })

  it('does not show redirect countdown for non-success orders', () => {
    vi.useFakeTimers()

    currentOrder = buildOrder({
      id: 'order-processing',
      status: 'PROCESSING',
      swapLegs: [
        {
          destinationAssetId: 'near:usdc',
          depositAddress: 'intents.test.near',
          depositType: 'INTENTS',
          amountIn: '10000000',
          amountInFormatted: '10',
          minAmountOut: '9',
          amountOutFormatted: '9',
          status: 'PROCESSING',
        },
      ],
    })

    render(
      <OrderPage
        orderId="order-processing"
        enableSuccessCountdownRedirect={true}
      />,
    )

    expect(screen.getAllByText('PROCESSING').length).toBeGreaterThan(0)
    expect(screen.queryByText(/Redirecting to investment in/i)).toBeNull()

    act(() => {
      vi.advanceTimersByTime(10_000)
    })

    expect(navigateMock).toHaveBeenCalledTimes(0)
  })
})
