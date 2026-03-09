import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

const challengeMutationFnMock = vi.fn()
const loginMutationFnMock = vi.fn()
const logoutMutationFnMock = vi.fn()
const meQueryFnMock = vi.fn()
const signWalletSigningRequestMock = vi.fn()

const accountState = {
  mode: 'wallet' as const,
  canAuthenticate: true,
}

const walletState: {
  chainType?: 'near' | 'evm' | 'solana' | 'webauthn' | 'bitcoin'
  address?: string
} = {
  chainType: undefined,
  address: undefined,
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => ({
    auth: {
      me: {
        queryOptions: () => ({
          queryKey: ['auth.me'],
          queryFn: meQueryFnMock,
        }),
      },
      logout: {
        mutationOptions: () => ({
          mutationFn: logoutMutationFnMock,
        }),
      },
      challenge: {
        mutationOptions: () => ({
          mutationFn: challengeMutationFnMock,
        }),
      },
      login: {
        mutationOptions: () => ({
          mutationFn: loginMutationFnMock,
        }),
      },
    },
  }),
}))

vi.mock('@/client/integrations/wallet', () => ({
  useAccount: () => accountState,
  useWallet: () => ({
    state: walletState,
    signMessage: vi.fn(),
  }),
}))

vi.mock('@/client/integrations/wallet/shared/signingRequests', () => ({
  signWalletSigningRequest: signWalletSigningRequestMock,
}))

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }
}

describe('useAppAuth', () => {
  beforeEach(() => {
    accountState.mode = 'wallet'
    accountState.canAuthenticate = true
    walletState.chainType = undefined
    walletState.address = undefined

    challengeMutationFnMock.mockReset()
    loginMutationFnMock.mockReset()
    logoutMutationFnMock.mockReset()
    meQueryFnMock.mockReset()
    signWalletSigningRequestMock.mockReset()

    meQueryFnMock.mockResolvedValue({ session: null })
    logoutMutationFnMock.mockResolvedValue({ ok: true })
  })

  it('stores a structured NOT_CONNECTED login error for local wallet guards', async () => {
    const { useAppAuth } = await import('./useAppAuth')
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    const { result } = renderHook(() => useAppAuth(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(result.current.login()).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
        },
      },
    })

    await waitFor(() => {
      expect(result.current.loginError?.appError.machine.reason).toBe(
        'NOT_CONNECTED',
      )
    })
    expect(result.current.loginError?.message).toBe(
      'Connect your wallet to continue.',
    )
    expect(challengeMutationFnMock).not.toHaveBeenCalled()
  })

  it('preserves structured auth errors returned by the login mutation', async () => {
    const { useAppAuth } = await import('./useAppAuth')
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

    walletState.chainType = 'near'
    walletState.address = 'user.near'

    challengeMutationFnMock.mockResolvedValue({
      challengeId: 'challenge-1',
      user: {
        userChainType: 'near',
        userAddress: 'user.near',
      },
      signingRequest: {
        messageType: 'NEP413',
        message: 'payload',
        recipient: 'example.com',
        nonce: Buffer.alloc(32, 7).toString('base64'),
      },
    })
    signWalletSigningRequestMock.mockResolvedValue({
      messageType: 'NEP413',
      message: 'payload',
      recipient: 'example.com',
      nonce: Buffer.alloc(32, 7).toString('base64'),
      publicKey: 'ed25519:test',
      signature: 'signature',
    })
    loginMutationFnMock.mockRejectedValue(
      toAppErrorError(
        createClientAppError({
          domain: 'AUTH',
          reason: 'CHALLENGE_EXPIRED',
          debug: {
            requestId: 'req-auth-1',
          },
        }),
      ),
    )

    const { result } = renderHook(() => useAppAuth(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(result.current.login()).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'AUTH',
          reason: 'CHALLENGE_EXPIRED',
        },
      },
    })

    await waitFor(() => {
      expect(result.current.loginError?.appError.machine.reason).toBe(
        'CHALLENGE_EXPIRED',
      )
    })
    expect(result.current.loginError?.message).toBe(
      'Your sign-in challenge expired. Try again.',
    )
    expect(result.current.loginError?.requestId).toBe('req-auth-1')
  })
})
