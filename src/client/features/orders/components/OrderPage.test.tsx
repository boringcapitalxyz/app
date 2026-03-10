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

  function resolveLinkPath(
    to: string,
    params?: Record<string, string>,
  ): string {
    let href = to
    if (!params) return href

    for (const [key, value] of Object.entries(params)) {
      href = href.replace(`$${key}`, value)
    }

    return href
  }

  return {
    ...actual,
    useNavigate: () => navigateMock,
    Link: ({
      children,
      to,
      params,
    }: {
      children: ReactNode
      to: string
      params?: Record<string, string>
    }) => <a href={resolveLinkPath(to, params)}>{children}</a>,
  }
})

const trpcMock = {
  orders: {
    getPersistedSnapshot: {
      queryOptions: ({ orderId }: { orderId: string }) => ({
        queryKey: ['orders.getPersistedSnapshot', orderId],
        queryFn: () => Promise.resolve(currentOrder),
      }),
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

function buildOrder(overrides?: Partial<Order>): Order {
  const base: Order = {
    id: 'order-1',
    investmentId: 'investment-1',
    bucketId: 'bucket-1',
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    status: 'SUCCESS',
    quote: {
      bucketId: 'bucket-1',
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
  }

  return {
    ...base,
    ...overrides,
    quote: {
      ...base.quote,
      ...overrides?.quote,
      legs: overrides?.quote?.legs ?? base.quote.legs,
    },
    swapLegs: overrides?.swapLegs ?? base.swapLegs,
  }
}

function buildCloseOrder(overrides?: Partial<Order>): Order {
  const base = buildOrder(overrides)

  return {
    ...base,
    quote: {
      ...base.quote,
      kind: 'EXIT',
    },
  }
}

function buildRebalanceOrder(overrides?: Partial<Order>): Order {
  const base = buildOrder(overrides)

  return {
    ...base,
    ...overrides,
    quote: {
      ...base.quote,
      ...overrides?.quote,
      kind: 'REBALANCE',
      fundingTokenId: 'near:btc',
      fundingToken: { symbol: 'BTC' },
      legs: overrides?.quote?.legs ?? [
        {
          assetId: 'near:eth',
          originAssetId: 'near:btc',
          weightBps: 10_000,
          spendAmount: '1',
          estimatedOutAmountFormatted: '0.5',
          token: { symbol: 'ETH' },
          originToken: { symbol: 'BTC' },
        },
      ],
    },
    swapLegs: overrides?.swapLegs ?? [
      {
        destinationAssetId: 'near:eth',
        depositAddress: 'intents.test.near',
        depositType: 'INTENTS',
        fundingTokenId: 'near:btc',
        amountIn: '100000000',
        amountInFormatted: '1',
        minAmountOut: '0.49',
        quotedOutAmountFormatted: '0.5',
        status: 'SUCCESS',
      },
    ],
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
      params: { id: 'investment-1' },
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

  it('auto-redirects on close success and links to investment', () => {
    vi.useFakeTimers()

    currentOrder = buildCloseOrder({
      id: 'order-close-success',
      status: 'SUCCESS',
    })

    render(
      <OrderPage
        orderId="order-close-success"
        enableSuccessCountdownRedirect={true}
      />,
    )

    expect(screen.getByRole('heading', { name: 'ORDER [CLOSE]' })).toBeTruthy()
    expect(screen.getByText(/Redirecting to investment in/i)).toBeTruthy()

    const cta = screen.getByRole('link', { name: 'VIEW INVESTMENT' })
    expect((cta as HTMLAnchorElement).getAttribute('href')).toBe(
      '/portfolio/investments/investment-1',
    )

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
      params: { id: 'investment-1' },
    })
  })

  it('routes close failures to linked investment', () => {
    currentOrder = buildCloseOrder({
      id: 'order-close-failed',
      status: 'FAILED',
      swapLegs: [
        {
          destinationAssetId: 'near:usdc',
          depositAddress: 'intents.test.near',
          depositType: 'INTENTS',
          amountIn: '10000000',
          amountInFormatted: '10',
          minAmountOut: '9',
          amountOutFormatted: '9',
          status: 'FAILED',
        },
      ],
    })

    render(
      <OrderPage
        orderId="order-close-failed"
        enableSuccessCountdownRedirect={false}
      />,
    )

    const retryAction = screen.getByRole('link', { name: 'VIEW INVESTMENT' })
    expect((retryAction as HTMLAnchorElement).getAttribute('href')).toBe(
      '/portfolio/investments/investment-1',
    )
    expect(screen.queryByRole('link', { name: 'RETRY' })).toBeNull()
  })

  it('shows rebalance success state and direct leg labels', () => {
    currentOrder = buildRebalanceOrder({
      id: 'order-rebalance-success',
      status: 'SUCCESS',
    })

    render(
      <OrderPage
        orderId="order-rebalance-success"
        enableSuccessCountdownRedirect={false}
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'ORDER [REBALANCE]' }),
    ).toBeTruthy()
    screen.getByText('Rebalance completed.')
    screen.getByText('REBALANCE REVIEW')
    screen.getByText('ROUTES')
    screen.getByText('1 BTC = 0.5 ETH')

    const linkedInvestment = screen.getAllByRole('link', {
      name: 'VIEW INVESTMENT',
    })[0]
    expect((linkedInvestment as HTMLAnchorElement).getAttribute('href')).toBe(
      '/portfolio/investments/investment-1',
    )
  })

  it('routes rebalance failures to linked investment', () => {
    currentOrder = buildRebalanceOrder({
      id: 'order-rebalance-failed',
      status: 'FAILED',
      swapLegs: [
        {
          destinationAssetId: 'near:eth',
          depositAddress: 'intents.test.near',
          depositType: 'INTENTS',
          fundingTokenId: 'near:btc',
          amountIn: '100000000',
          amountInFormatted: '1',
          minAmountOut: '0.49',
          quotedOutAmountFormatted: '0.5',
          status: 'FAILED',
        },
      ],
    })

    render(
      <OrderPage
        orderId="order-rebalance-failed"
        enableSuccessCountdownRedirect={false}
      />,
    )

    const viewInvestment = screen.getByRole('link', {
      name: 'VIEW INVESTMENT',
    })
    expect((viewInvestment as HTMLAnchorElement).getAttribute('href')).toBe(
      '/portfolio/investments/investment-1',
    )
    expect(screen.queryByRole('link', { name: 'RETRY' })).toBeNull()
  })

  it('routes open failures to linked investment retry', () => {
    currentOrder = buildOrder({
      id: 'order-open-failed',
      status: 'FAILED',
      swapLegs: [
        {
          destinationAssetId: 'near:usdc',
          depositAddress: 'intents.test.near',
          depositType: 'INTENTS',
          amountIn: '10000000',
          amountInFormatted: '10',
          minAmountOut: '9',
          amountOutFormatted: '9',
          status: 'FAILED',
        },
      ],
    })

    render(
      <OrderPage
        orderId="order-open-failed"
        enableSuccessCountdownRedirect={false}
      />,
    )

    const retryAction = screen.getByRole('link', { name: 'RETRY' })
    expect((retryAction as HTMLAnchorElement).getAttribute('href')).toBe(
      '/portfolio/investments/investment-1',
    )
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
