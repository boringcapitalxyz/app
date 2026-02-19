import { act, cleanup, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CreateBucketDialog } from './CreateBucketDialog'

import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'
import type { Bucket } from '@/shared/domain/types'

const { navigateMock, mutateAsyncMock, resetMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  mutateAsyncMock: vi.fn(),
  resetMock: vi.fn(),
}))

let createMutationOptions: {
  onError?: () => void
  onSuccess?: (
    created: {
      bucket: Bucket
      investmentId: string
    },
    input: {
      id: string
      name: string
      components: Array<{ assetId: string; weightBps: number }>
    },
  ) => Promise<void> | void
} | null = null

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof ReactRouter>(
    '@tanstack/react-router',
  )

  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useMutation: (options: unknown) => {
      createMutationOptions = options as typeof createMutationOptions
      return {
        mutateAsync: mutateAsyncMock,
        reset: resetMock,
        isPending: false,
        error: null,
      }
    },
  }
})

const trpcMock = {
  buckets: {
    list: {
      queryOptions: () => ({
        queryKey: ['buckets.list'],
        queryFn: () => Promise.resolve([]),
      }),
    },
    componentTokens: {
      queryOptions: () => ({
        queryKey: ['buckets.componentTokens'],
        queryFn: () => Promise.resolve([]),
      }),
    },
    create: {
      mutationOptions: () => ({
        mutationFn: vi.fn(),
      }),
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

vi.mock('@/client/integrations/auth/useAppAuth', () => ({
  useAppAuth: () => ({
    session: {
      intentsUserId: 'user-1',
      chainType: 'near',
      address: 'alice.near',
    },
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

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <CreateBucketDialog />
    </QueryClientProvider>,
  )
}

describe('CreateBucketDialog', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    mutateAsyncMock.mockReset()
    resetMock.mockReset()
    createMutationOptions = null
  })

  afterEach(() => {
    cleanup()
  })

  it('redirects to the created bucket page on create success', async () => {
    renderDialog()

    expect(createMutationOptions?.onSuccess).toBeTypeOf('function')
    if (!createMutationOptions?.onSuccess) {
      throw new Error('Expected create mutation onSuccess callback')
    }

    const created = {
      bucket: {
        id: 'server-created-id',
        name: 'My bucket',
        description: '',
        riskTag: 'custom',
        benchmarkIds: ['bitcoin', 'sp500', 'gold'],
        components: [{ assetId: 'near:usdc', weightBps: 10_000 }],
      },
      investmentId: 'investment-1',
    }

    await act(async () => {
      await createMutationOptions?.onSuccess?.(created, {
        id: 'client-optimistic-id',
        name: 'My bucket',
        components: [{ assetId: 'near:usdc', weightBps: 10_000 }],
      })
    })

    expect(navigateMock).toHaveBeenCalledTimes(1)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/portfolio/investments/$id',
      params: { id: 'investment-1' },
    })
  })

  it('does not redirect on create error', () => {
    renderDialog()

    expect(createMutationOptions?.onError).toBeTypeOf('function')
    createMutationOptions?.onError?.()

    expect(navigateMock).toHaveBeenCalledTimes(0)
  })
})
