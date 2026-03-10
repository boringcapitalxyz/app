import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Order } from '@/shared/domain/types'
import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

const orderSnapshotQueryFnMock = vi.fn()

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => ({
    orders: {
      getPersistedSnapshot: {
        queryOptions: ({ orderId }: { orderId: string }) => ({
          queryKey: ['orders.getPersistedSnapshot', orderId],
          queryFn: orderSnapshotQueryFnMock,
        }),
      },
    },
  }),
}))

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: any }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }
}

function buildAppErrorError(
  args: Parameters<typeof createClientAppError>[0],
): Error & { appError: ReturnType<typeof createClientAppError> } {
  return toAppErrorError(createClientAppError(args))
}

function makePendingOrder(id: string): Order {
  const now = new Date('2026-02-01T00:00:00.000Z')
  return {
    id,
    investmentId: 'investment-id',
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status: 'PENDING_DEPOSIT',
    intentsAccountId: 'owner.near',
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'EXIT',
      spendAmount: 'ALL',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '1',
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: 'nep141:usdt.tether-token.near',
        depositAddress: 'deposit.intents.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:btc.omft.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '90',
        amountOutFormatted: '0.000001',
        status: 'PENDING_DEPOSIT',
      },
    ],
  }
}

describe('usePreparedOrderLifecycle', () => {
  beforeEach(() => {
    orderSnapshotQueryFnMock.mockReset()
  })

  it('returns immediate execution error details from start()', async () => {
    const { usePreparedOrderLifecycle } =
      await import('./usePreparedOrderLifecycle')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    })

    const { result } = renderHook(
      () =>
        usePreparedOrderLifecycle({
          onSuccess: vi.fn(),
        }),
      {
        wrapper: createWrapper(queryClient),
      },
    )

    const outcome = await result.current.start(() =>
      Promise.reject(
        buildAppErrorError({
          domain: 'ORDER',
          reason: 'ALREADY_IN_PROGRESS',
          debug: {
            requestId: 'req-lifecycle',
            retryable: true,
          },
        }),
      ),
    )

    expect(outcome.ok).toBe(false)
    if (outcome.ok) {
      throw new Error('Expected start() to return failure')
    }

    expect(outcome.error.appError.machine).toMatchObject({
      domain: 'ORDER',
      reason: 'ALREADY_IN_PROGRESS',
    })
    expect(outcome.error.message).toBe('An order is already in progress.')
    expect(outcome.error.requestId).toBe('req-lifecycle')
    expect(outcome.error.retryable).toBe(true)
    expect('errorMessage' in outcome).toBe(false)
  })

  it('returns created order from start() on success', async () => {
    const { usePreparedOrderLifecycle } =
      await import('./usePreparedOrderLifecycle')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    })

    const order = makePendingOrder('00000000-0000-0000-0000-000000000799')
    orderSnapshotQueryFnMock.mockResolvedValue(order)

    const { result } = renderHook(
      () =>
        usePreparedOrderLifecycle({
          onSuccess: vi.fn(),
        }),
      {
        wrapper: createWrapper(queryClient),
      },
    )

    const outcome = await result.current.start(() => Promise.resolve(order))

    expect(outcome).toEqual({
      ok: true,
      order,
    })
  })
})
