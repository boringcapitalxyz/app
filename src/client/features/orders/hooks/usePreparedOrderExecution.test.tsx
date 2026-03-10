import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Order } from '@/shared/domain/types'
import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

const publishSignedIntentsMock = vi.fn()
const finalizePreparedOrderMock = vi.fn()
const cancelPreparedOrderMock = vi.fn()
const orderSnapshotQueryFnMock = vi.fn()
const signWalletSigningRequestsMock = vi.fn()

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => ({
    intents: {
      publishSignedIntents: {
        mutationOptions: () => ({
          mutationFn: publishSignedIntentsMock,
        }),
      },
    },
    orders: {
      finalizePreparedOrder: {
        mutationOptions: () => ({
          mutationFn: finalizePreparedOrderMock,
        }),
      },
      cancelPreparedOrder: {
        mutationOptions: () => ({
          mutationFn: cancelPreparedOrderMock,
        }),
      },
      getPersistedSnapshot: {
        queryOptions: ({ orderId }: { orderId: string }) => ({
          queryKey: ['orders.getPersistedSnapshot', orderId],
          queryFn: orderSnapshotQueryFnMock,
        }),
      },
    },
  }),
}))

vi.mock('@/client/integrations/auth/useAppAuth', () => ({
  useAppAuth: () => ({
    session: null,
    isLoading: false,
    isLoggedIn: true,
    canLoginWithWallet: true,
    login: vi.fn(),
    logout: vi.fn(),
    loginError: null,
    isLoggingIn: false,
    isLoggingOut: false,
  }),
}))

vi.mock('@/client/integrations/wallet', () => ({
  useAccount: () => ({
    mode: 'wallet',
    canAuthenticate: true,
  }),
  useWallet: () => ({
    signMessage: vi.fn(),
  }),
}))

vi.mock('@/client/integrations/wallet/shared/signingRequests', () => ({
  signWalletSigningRequests: signWalletSigningRequestsMock,
}))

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
      kind: 'INVEST',
      spendAmount: '1',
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
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'deposit.intents.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '90',
        amountOutFormatted: '0.000001',
        status: 'PENDING_DEPOSIT',
      },
    ],
  }
}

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

describe('usePreparedOrderExecution', () => {
  beforeEach(() => {
    publishSignedIntentsMock.mockReset()
    finalizePreparedOrderMock.mockReset()
    cancelPreparedOrderMock.mockReset()
    orderSnapshotQueryFnMock.mockReset()
    signWalletSigningRequestsMock.mockReset()
  })

  it('runs prepare -> sign -> publish -> finalize and seeds poll cache', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const order = makePendingOrder('00000000-0000-0000-0000-000000000701')
    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000701',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
    })

    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockResolvedValue({ intentHashes: ['intent-1'] })
    finalizePreparedOrderMock.mockResolvedValue({ order })
    orderSnapshotQueryFnMock.mockResolvedValue(order)

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    const finalized = await result.current.executePreparedOrder({
      prepareDraft,
      userAddress: 'owner.near',
      userChainType: 'near',
    })

    expect(finalized.id).toBe(order.id)
    expect(prepareDraft).toHaveBeenCalledTimes(1)
    expect(signWalletSigningRequestsMock).toHaveBeenCalledTimes(1)
    expect(publishSignedIntentsMock).toHaveBeenCalledWith(
      {
        user: {
          userAddress: 'owner.near',
          userChainType: 'near',
        },
        signedMessages: [
          { messageType: 'ERC191', message: '{}', signature: '0xsig' },
        ],
        quoteHashes: [],
      },
      expect.anything(),
    )
    expect(finalizePreparedOrderMock).toHaveBeenCalledWith(
      {
        draftExecutionId: '00000000-0000-0000-0000-000000000701',
      },
      expect.anything(),
    )
    expect(cancelPreparedOrderMock).not.toHaveBeenCalled()

    expect(
      queryClient.getQueryData(['orders.getPersistedSnapshot', order.id]),
    ).toMatchObject({ id: order.id })
  })

  it('maps wallet signature rejection and does not publish/finalize', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000702',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
    })

    signWalletSigningRequestsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'WALLET',
        reason: 'SIGN_REJECTED',
      }),
    )
    cancelPreparedOrderMock.mockResolvedValue({
      released: true,
      reason: 'released',
    })

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.executePreparedOrder({
        prepareDraft,
        userAddress: 'owner.near',
        userChainType: 'near',
      }),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'SIGN_REJECTED',
        },
      },
    })

    expect(publishSignedIntentsMock).not.toHaveBeenCalled()
    expect(finalizePreparedOrderMock).not.toHaveBeenCalled()
    expect(cancelPreparedOrderMock).toHaveBeenCalledWith(
      {
        draftExecutionId: '00000000-0000-0000-0000-000000000702',
      },
      expect.anything(),
    )
  })

  it('attempts finalize recovery when publish fails with NONCE_USED', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000703',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
      draftMeta: { kind: 'EXIT' },
    })

    const order = makePendingOrder('00000000-0000-0000-0000-000000000703')

    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'ORDER',
        reason: 'NONCE_ALREADY_USED',
      }),
    )
    finalizePreparedOrderMock.mockResolvedValue({ order })
    orderSnapshotQueryFnMock.mockResolvedValue(order)

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    const finalized = await result.current.executePreparedOrder({
      prepareDraft,
      userAddress: 'owner.near',
      userChainType: 'near',
    })

    expect(finalized.id).toBe(order.id)
    expect(finalizePreparedOrderMock).toHaveBeenCalledWith(
      {
        draftExecutionId: '00000000-0000-0000-0000-000000000703',
      },
      expect.anything(),
    )
    expect(cancelPreparedOrderMock).not.toHaveBeenCalled()
  })

  it('retries finalize once and recovers an already-created order', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000704',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
      draftMeta: { kind: 'EXIT' },
    })
    const order = makePendingOrder('00000000-0000-0000-0000-000000000704')

    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockResolvedValue({ intentHashes: ['intent-1'] })
    finalizePreparedOrderMock
      .mockRejectedValueOnce(new Error('NETWORK_ERROR: finalize timeout'))
      .mockResolvedValueOnce({ order })
    orderSnapshotQueryFnMock.mockResolvedValue(order)

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    const finalized = await result.current.executePreparedOrder({
      prepareDraft,
      userAddress: 'owner.near',
      userChainType: 'near',
    })

    expect(finalized.id).toBe(order.id)
    expect(finalizePreparedOrderMock).toHaveBeenCalledTimes(2)
    expect(finalizePreparedOrderMock).toHaveBeenNthCalledWith(
      1,
      {
        draftExecutionId: '00000000-0000-0000-0000-000000000704',
      },
      expect.anything(),
    )
    expect(finalizePreparedOrderMock).toHaveBeenNthCalledWith(
      2,
      {
        draftExecutionId: '00000000-0000-0000-0000-000000000704',
      },
      expect.anything(),
    )
  })

  it('surfaces actionable recovery guidance for ambiguous publish failures', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000705',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
      draftMeta: { kind: 'EXIT' },
    })

    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'ORDER',
        reason: 'PUBLISH_AMBIGUOUS',
      }),
    )

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.executePreparedOrder({
        prepareDraft,
        userAddress: 'owner.near',
        userChainType: 'near',
      }),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'ORDER',
          reason: 'PUBLISH_AMBIGUOUS',
        },
      },
      message:
        'Close submission status is uncertain. Retry this close to resume the same prepared close draft instead of creating a conflicting new close.',
    })

    expect(finalizePreparedOrderMock).not.toHaveBeenCalled()
    expect(cancelPreparedOrderMock).not.toHaveBeenCalled()
  })

  it('uses rebalance-specific recovery guidance for ambiguous publish failures', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000706',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
      draftMeta: { kind: 'REBALANCE' },
    })

    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockRejectedValue(
      new Error('NETWORK_ERROR: relay unavailable'),
    )

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.executePreparedOrder({
        prepareDraft,
        userAddress: 'owner.near',
        userChainType: 'near',
      }),
    ).rejects.toThrow(
      'Rebalance submission status is uncertain. Retry this rebalance to resume the same prepared rebalance draft instead of creating a conflicting new rebalance.',
    )

    expect(finalizePreparedOrderMock).not.toHaveBeenCalled()
    expect(cancelPreparedOrderMock).not.toHaveBeenCalled()
  })

  it('keeps signature rejection message when cancel cleanup fails', async () => {
    const { usePreparedOrderExecution } =
      await import('./usePreparedOrderExecution')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const prepareDraft = vi.fn().mockResolvedValue({
      draftExecutionId: '00000000-0000-0000-0000-000000000704',
      signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
    })

    signWalletSigningRequestsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'WALLET',
        reason: 'SIGN_REJECTED',
      }),
    )
    cancelPreparedOrderMock.mockRejectedValue(
      new Error('cleanup transport failed'),
    )

    const { result } = renderHook(() => usePreparedOrderExecution(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.executePreparedOrder({
        prepareDraft,
        userAddress: 'owner.near',
        userChainType: 'near',
      }),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'SIGN_REJECTED',
        },
      },
    })

    expect(publishSignedIntentsMock).not.toHaveBeenCalled()
    expect(finalizePreparedOrderMock).not.toHaveBeenCalled()
    expect(cancelPreparedOrderMock).toHaveBeenCalledTimes(1)
  })
})
