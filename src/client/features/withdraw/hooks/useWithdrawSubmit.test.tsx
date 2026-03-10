import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

const prepareWithdrawMock = vi.fn()
const publishSignedIntentsMock = vi.fn()
const signWalletSigningRequestsMock = vi.fn()

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => ({
    withdraw: {
      prepare: {
        mutationOptions: () => ({
          mutationFn: prepareWithdrawMock,
        }),
      },
    },
    intents: {
      publishSignedIntents: {
        mutationOptions: () => ({
          mutationFn: publishSignedIntentsMock,
        }),
      },
    },
  }),
}))

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => ({
    signMessage: vi.fn(),
  }),
}))

vi.mock('@/client/integrations/wallet/shared/signingRequests', () => ({
  signWalletSigningRequests: signWalletSigningRequestsMock,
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

function makePreparedWithdraw() {
  return {
    intentsIntentId: 'intent-1',
    depositAddress: 'deposit.intents.near',
    quoteHashes: ['quote-1'],
    signingRequests: [{ legIndex: 0, messageType: 'ERC191', message: '{}' }],
  }
}

function makeInput() {
  return {
    intentsAccountId: 'owner.near',
    originAssetId: 'nep141:usdt.tether-token.near',
    destinationAssetId: 'nep141:usdt.tether-token.near',
    destinationChain: 'near',
    amount: '1',
    recipient: 'owner.near',
    slippageBps: 50,
    userAddress: 'owner.near',
    userChainType: 'near' as const,
  }
}

describe('useWithdrawSubmit', () => {
  beforeEach(() => {
    prepareWithdrawMock.mockReset()
    publishSignedIntentsMock.mockReset()
    signWalletSigningRequestsMock.mockReset()
  })

  it('preserves NONCE_ALREADY_USED publish failures', async () => {
    const { useWithdrawSubmit } = await import('./useWithdrawSubmit')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    prepareWithdrawMock.mockResolvedValue(makePreparedWithdraw())
    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'ORDER',
        reason: 'NONCE_ALREADY_USED',
      }),
    )

    const { result } = renderHook(() => useWithdrawSubmit(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.submitWithdraw(makeInput()),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'ORDER',
          reason: 'NONCE_ALREADY_USED',
        },
      },
    })
  })

  it('preserves PUBLISH_AMBIGUOUS publish failures', async () => {
    const { useWithdrawSubmit } = await import('./useWithdrawSubmit')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    prepareWithdrawMock.mockResolvedValue(makePreparedWithdraw())
    signWalletSigningRequestsMock.mockResolvedValue([
      { messageType: 'ERC191', message: '{}', signature: '0xsig' },
    ])
    publishSignedIntentsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'ORDER',
        reason: 'PUBLISH_AMBIGUOUS',
      }),
    )

    const { result } = renderHook(() => useWithdrawSubmit(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.submitWithdraw(makeInput()),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'ORDER',
          reason: 'PUBLISH_AMBIGUOUS',
        },
      },
    })
  })

  it('keeps wallet signature rejection behavior unchanged', async () => {
    const { useWithdrawSubmit } = await import('./useWithdrawSubmit')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    prepareWithdrawMock.mockResolvedValue(makePreparedWithdraw())
    signWalletSigningRequestsMock.mockRejectedValue(
      buildAppErrorError({
        domain: 'WALLET',
        reason: 'SIGN_REJECTED',
      }),
    )

    const { result } = renderHook(() => useWithdrawSubmit(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.submitWithdraw(makeInput()),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'SIGN_REJECTED',
        },
      },
    })

    expect(publishSignedIntentsMock).not.toHaveBeenCalled()
  })

  it('keeps generic wallet signing failures mapped to SIGN_FAILED', async () => {
    const { useWithdrawSubmit } = await import('./useWithdrawSubmit')

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    prepareWithdrawMock.mockResolvedValue(makePreparedWithdraw())
    signWalletSigningRequestsMock.mockRejectedValue(
      new Error('wallet transport failed'),
    )

    const { result } = renderHook(() => useWithdrawSubmit(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.submitWithdraw(makeInput()),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'SIGN_FAILED',
        },
      },
    })

    expect(publishSignedIntentsMock).not.toHaveBeenCalled()
  })
})
