import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InvestmentPage } from './InvestmentPage'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'

import { createClientAppError } from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

const {
  invalidateQueriesMock,
  investmentAssetBreakdownTableMock,
  navigateMock,
  useQueryMock,
} = vi.hoisted(() => ({
  invalidateQueriesMock: vi.fn(),
  investmentAssetBreakdownTableMock: vi.fn(),
  navigateMock: vi.fn(),
  useQueryMock: vi.fn(),
}))

let accountMock: any
let authMock: any
let closeFlowMock: any
let investmentQueryResult: any
let nowQuoteQueryResult: any
let lifecycleCallCount = 0
let lifecycleMocks: Array<any> = []
let mutationCallCount = 0
let mutationMocks: Array<any> = []
let preparedExecutionCallCount = 0
let preparedExecutionMocks: Array<any> = []
let rebalancePreviewMock: any
let walletMock: any

vi.mock('@headlessui/react', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogBackdrop: ({ children, ...rest }: any) => (
    <div {...rest}>{children}</div>
  ),
  DialogPanel: ({ children, ...rest }: any) => <div {...rest}>{children}</div>,
  DialogTitle: ({ children, ...rest }: any) => <h2 {...rest}>{children}</h2>,
}))

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useMutation: () => {
      const result = mutationMocks[mutationCallCount % 2]
      mutationCallCount += 1
      return result
    },
    useQuery: (options: any) => useQueryMock(options),
    useQueryClient: () => ({
      invalidateQueries: invalidateQueriesMock,
    }),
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
    Link: ({
      children,
      to,
      params,
      ...rest
    }: {
      children: ReactNode
      to: string
      params?: Record<string, string>
    }) => (
      <a href={resolveLinkPath(to, params)} {...rest}>
        {children}
      </a>
    ),
    useNavigate: () => navigateMock,
  }
})

vi.mock('@/client/features/buckets', () => ({
  BucketDetail: () => <div>Bucket detail</div>,
  PerformanceChart: () => <div>Performance chart</div>,
}))

vi.mock('@/client/features/deposit', () => ({
  DepositWidget: () => <div>Deposit widget</div>,
}))

vi.mock('@/client/features/orders', () => ({
  BucketOrderPanel: ({ onOpenConfirm }: any) => (
    <button
      type="button"
      onClick={() =>
        onOpenConfirm({
          preview: {
            bucketId: 'bucket-1',
            fundingTokenId: 'usdc.near',
            kind: 'INVEST',
            spendAmount: '10',
            slippageBps: 50,
            disclaimer: 'Test preview',
            legs: [],
          },
          fundingToken: {
            id: 'usdc.near',
            symbol: 'USDC',
            decimals: 6,
            blockchain: 'near',
          },
          inputs: {
            investmentId: 'investment-1',
            bucketId: 'bucket-1',
            spendAmount: '10',
            slippageBps: 50,
            signerChainType: 'near',
            signerAddress: 'alice.near',
            funding: {
              mode: 'SINGLE',
              fundingTokenId: 'usdc.near',
            },
          },
        })
      }
    >
      OPEN CONFIRM
    </button>
  ),
  OrderExecutionStatusPanel: ({ error }: any) => (
    <div>{error?.message ?? 'Order status panel'}</div>
  ),
  QuotePreview: () => <div>QUOTE PREVIEW</div>,
}))

vi.mock('./InvestmentAssetBreakdownTable', () => ({
  InvestmentAssetBreakdownTable: (props: any) => {
    investmentAssetBreakdownTableMock(props)
    return <div>Asset breakdown</div>
  },
}))

vi.mock('./InvestmentSummaryCards', () => ({
  InvestmentSummaryCards: () => <div>Summary cards</div>,
}))

vi.mock('@/client/integrations/auth/useAppAuth', () => ({
  useAppAuth: () => authMock,
}))

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => ({
    deposit: {
      tokens: {
        queryOptions: () => ({
          queryKey: ['deposit.tokens'],
          queryFn: () => [],
        }),
      },
    },
    orders: {
      closeOpenInvestment: { mutationOptions: () => ({}) },
      getPersistedSnapshot: {
        queryOptions: ({ orderId }: { orderId: string }) => ({
          queryKey: ['orders.getPersistedSnapshot', orderId],
          queryFn: () => null,
        }),
      },
      prepareExit: { mutationOptions: () => ({}) },
      prepareInvest: { mutationOptions: () => ({}) },
      prepareRebalance: { mutationOptions: () => ({}) },
    },
    portfolio: {
      getInvestmentNowQuote: {
        queryOptions: ({ investmentId }: { investmentId: string }) => ({
          queryKey: ['portfolio.getInvestmentNowQuote', investmentId],
          queryFn: () => null,
        }),
      },
      getInvestmentPage: {
        queryKey: ({ investmentId }: { investmentId: string }) => [
          'portfolio.getInvestmentPage',
          investmentId,
        ],
        queryOptions: ({ investmentId }: { investmentId: string }) => ({
          queryKey: ['portfolio.getInvestmentPage', investmentId],
          queryFn: () => investmentQueryResult.data,
        }),
      },
    },
  }),
}))

vi.mock('@/client/integrations/wallet', () => ({
  useAccount: () => accountMock,
  useWallet: () => walletMock,
}))

vi.mock('../hooks/useCloseEligibility', () => ({
  isSupportedOrderChainType: (chainType: string | undefined) =>
    chainType === 'near' ||
    chainType === 'evm' ||
    chainType === 'solana' ||
    chainType === 'webauthn',
}))

vi.mock('../hooks/useInvestmentCloseFlow', () => ({
  useInvestmentCloseFlow: () => closeFlowMock,
}))

vi.mock('../hooks/useRebalancePreview', () => ({
  useRebalancePreview: () => rebalancePreviewMock,
}))

vi.mock('@/client/features/orders/hooks/usePreparedOrderExecution', () => ({
  usePreparedOrderExecution: () => {
    const result = preparedExecutionMocks[preparedExecutionCallCount % 2]
    preparedExecutionCallCount += 1
    return result
  },
}))

vi.mock('@/client/features/orders/hooks/usePreparedOrderLifecycle', () => ({
  usePreparedOrderLifecycle: () => {
    const result = lifecycleMocks[lifecycleCallCount % 2]
    lifecycleCallCount += 1
    return result
  },
}))

function buildInvestmentPageData(status: 'OPEN' | 'RUNNING') {
  const openOrder =
    status === 'RUNNING'
      ? {
          id: 'order-open',
          createdAt: new Date('2026-02-01T00:00:00Z'),
          quote: {
            bucketId: 'bucket-1',
            fundingTokenId: 'usdc.near',
            kind: 'INVEST',
            spendAmount: '10',
            slippageBps: 50,
            disclaimer: 'Test quote',
            legs: [],
          },
          swapLegs: [],
          status: 'SUCCESS',
        }
      : null

  return {
    activeOrder: null,
    bucket: {
      id: 'bucket-1',
      components: [{ assetId: 'near:usdc', weightBps: 10_000 }],
    },
    bucketId: 'bucket-1',
    bucketName: 'Left Curve',
    closeOrder: null,
    closeRequirements: { requirements: [] },
    comparison: null,
    currentHoldings: [],
    investedUsd: '100.00',
    investment: {
      closeAt: null,
      closeOrderId: null,
      createdAt: new Date('2026-02-01T00:00:00Z'),
      id: 'investment-1',
      intentsAccountId: 'alice.near',
      openAt: new Date('2026-02-01T00:00:00Z'),
      openOrderId: openOrder?.id ?? null,
      status,
    },
    lifecycle:
      status === 'RUNNING'
        ? {
            closeAt: null,
            openAt: new Date('2026-02-01T00:00:00Z'),
          }
        : null,
    openOrder,
    pageConfig: {
      defaultFundingTokenId: 'usdc.near',
      defaultSlippageBps: 50,
      defaultSpendAmount: '10',
    },
    performance: null,
    pnlPct: '20.00',
    pnlUsd: '20.00',
    valueUsd: '120.00',
  }
}

function buildLifecycleMock(overrides?: Partial<any>) {
  return {
    error: null,
    isDismissLocked: false,
    isRefreshing: false,
    orderId: null,
    order: null,
    phase: 'IDLE',
    reset: vi.fn(),
    start: vi.fn().mockResolvedValue({ ok: true }),
    status: null,
    updatedAt: null,
    ...overrides,
  }
}

function buildMutationMock() {
  return {
    isPending: false,
    mutateAsync: vi.fn(),
    reset: vi.fn(),
  }
}

function buildRebalancePreview() {
  return {
    kind: 'REBALANCE',
    quotePreview: {
      bucketId: 'bucket-1',
      fundingTokenId: 'btc.near',
      fundingToken: { symbol: 'BTC' },
      kind: 'REBALANCE',
      spendAmount: '0.25',
      slippageBps: 50,
      disclaimer: 'Test rebalance quote',
      legs: [],
    },
    assets: [],
    proposedLegs: [],
    skippedLegs: [],
    skippedLegCount: 0,
    totalPortfolioValueUsd: 100,
    totalDriftUsd: 10,
    totalDriftAddressedUsd: 10,
    residualDriftUsd: 0,
    message: null,
  }
}

describe('InvestmentPage', () => {
  beforeEach(() => {
    invalidateQueriesMock.mockReset()
    investmentAssetBreakdownTableMock.mockReset()
    navigateMock.mockReset()
    lifecycleCallCount = 0
    mutationCallCount = 0
    preparedExecutionCallCount = 0

    accountMock = { canMutate: true }
    authMock = { isLoading: false, isLoggedIn: true }
    closeFlowMock = {
      dialogProps: {
        closeQuotePreview: null,
        confirmDisabledIssue: null,
        error: null,
        execution: null,
        investment: null,
        isQuoteLoading: false,
        isSubmitting: false,
        onClose: vi.fn(),
        onCloseToSymbolChange: vi.fn(),
        onConfirm: vi.fn(),
        quoteError: null,
        skippedLegs: [],
        symbolOptions: [],
      },
      intents: {
        balancesByTokenId: {},
        error: null,
        errorMessage: null,
        errors: [],
        intentsAccountId: 'alice.near',
        isLoading: false,
        refetch: vi.fn(),
        tokens: [],
      },
    }
    investmentQueryResult = {
      data: buildInvestmentPageData('OPEN'),
      dataUpdatedAt: Date.now(),
      error: null,
      isFetching: false,
      isLoading: false,
      isPending: false,
      refetch: vi
        .fn()
        .mockResolvedValue({ data: buildInvestmentPageData('OPEN') }),
    }
    nowQuoteQueryResult = {
      data: null,
      error: null,
      isFetching: false,
      isLoading: false,
      isPending: false,
    }
    lifecycleMocks = [buildLifecycleMock(), buildLifecycleMock()]
    mutationMocks = [buildMutationMock(), buildMutationMock()]
    preparedExecutionMocks = [
      { executePreparedOrder: vi.fn(), isPending: false, reset: vi.fn() },
      { executePreparedOrder: vi.fn(), isPending: false, reset: vi.fn() },
    ]
    rebalancePreviewMock = {
      errorMessage: null,
      isLoading: false,
      preview: null,
      reset: vi.fn(),
    }
    walletMock = {
      state: {
        address: 'alice.near',
        chainType: 'near',
        network: 'mainnet',
      },
      statesByChain: {
        near: {
          address: 'alice.near',
        },
      },
    }

    useQueryMock.mockImplementation((options: any) => {
      const key = options.queryKey?.[0]
      if (key === 'portfolio.getInvestmentPage') return investmentQueryResult
      if (key === 'portfolio.getInvestmentNowQuote') return nowQuoteQueryResult
      if (key === 'deposit.tokens') {
        return {
          data: [],
          error: null,
          isFetching: false,
          isLoading: false,
          isPending: false,
        }
      }
      return {
        data: null,
        error: null,
        isFetching: false,
        isLoading: false,
        isPending: false,
      }
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('renders structured execute failures in the confirm modal', async () => {
    const executeError = presentAppError(
      createClientAppError({
        domain: 'ORDER',
        reason: 'PUBLISH_NETWORK_ERROR',
        debug: {
          requestId: 'req-invest-1',
          retryable: true,
        },
      }),
    )
    lifecycleMocks = [
      buildLifecycleMock({
        start: vi.fn().mockResolvedValue({ ok: false, error: executeError }),
      }),
      buildLifecycleMock(),
    ]

    render(<InvestmentPage investmentId="investment-1" />)

    fireEvent.click(screen.getByRole('button', { name: 'OPEN CONFIRM' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(
      await screen.findByText('Publishing failed. Try again.'),
    ).toBeTruthy()
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-invest-1')
  })

  it('renders structured rebalance failures in the dialog state', async () => {
    investmentQueryResult = {
      ...investmentQueryResult,
      data: buildInvestmentPageData('RUNNING'),
      refetch: vi
        .fn()
        .mockResolvedValue({ data: buildInvestmentPageData('RUNNING') }),
    }
    const rebalanceError = presentAppError(
      createClientAppError({
        domain: 'ORDER',
        reason: 'PUBLISH_NETWORK_ERROR',
        debug: {
          requestId: 'req-rebalance-1',
          retryable: true,
        },
      }),
    )
    lifecycleMocks = [
      buildLifecycleMock(),
      buildLifecycleMock({
        start: vi.fn().mockResolvedValue({ ok: false, error: rebalanceError }),
      }),
    ]
    rebalancePreviewMock = {
      errorMessage: null,
      isLoading: false,
      preview: buildRebalancePreview(),
      reset: vi.fn(),
    }

    render(<InvestmentPage investmentId="investment-1" />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Rebalance Left Curve position' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Confirm rebalance' }))

    expect(
      await screen.findByText('Publishing failed. Try again.'),
    ).toBeTruthy()
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-rebalance-1')
  })

  it('ignores stale cached skipped legs after the investment closes', () => {
    const runningData = buildInvestmentPageData('RUNNING')
    const closeAt = new Date('2026-02-02T00:00:00Z')

    investmentQueryResult = {
      ...investmentQueryResult,
      data: {
        ...runningData,
        closeOrder: {
          id: 'order-close',
          createdAt: closeAt,
          quote: {
            bucketId: 'bucket-1',
            fundingTokenId: 'usdc.near',
            kind: 'CLOSE',
            spendAmount: '8',
            slippageBps: 50,
            disclaimer: 'Test close quote',
            legs: [],
          },
          swapLegs: [],
          status: 'SUCCESS',
        },
        currentHoldings: [
          {
            assetId: 'nep141:btc.omft.near',
            symbol: 'BTC',
            icon: null,
            amountFormatted: '0.0002',
            markPriceUsd: 40_000,
            valueUsd: 8,
          },
        ],
        investment: {
          ...runningData.investment,
          closeAt,
          closeOrderId: 'order-close',
          status: 'CLOSED',
        },
        lifecycle: {
          ...runningData.lifecycle!,
          closeAt,
        },
        openOrder: {
          ...runningData.openOrder!,
          quote: {
            ...runningData.openOrder!.quote,
            legs: [
              {
                assetId: 'nep141:btc.omft.near',
                spendAmountUsd: '10',
                token: { symbol: 'BTC' },
                weightBps: 10_000,
              },
            ],
          },
          swapLegs: [
            {
              destinationAssetId: 'nep141:btc.omft.near',
              amountOutFormatted: '0.0002',
            },
          ],
        },
        pnlPct: '-20.00',
        pnlUsd: '-2.00',
        valueUsd: '8.00',
      },
    }
    nowQuoteQueryResult = {
      ...nowQuoteQueryResult,
      data: {
        exitToTokenId: 'usdc.near',
        quotePreview: { legs: [] },
        quotedAt: new Date('2026-02-01T12:00:00Z'),
        skippedLegCount: 1,
        skippedLegs: [
          {
            assetId: 'nep141:btc.omft.near',
            reason: 'TOO_SMALL_OR_UNROUTABLE',
            symbol: 'BTC',
          },
        ],
      },
    }

    render(<InvestmentPage investmentId="investment-1" />)

    expect(investmentAssetBreakdownTableMock).toHaveBeenCalled()
    const props = investmentAssetBreakdownTableMock.mock.calls.at(-1)?.[0]
    expect(props.headerCloseLabel).toBe('CLOSE')
    expect(props.assetRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assetId: 'nep141:btc.omft.near',
          closeValueUsd: null,
          valueSource: null,
        }),
      ]),
    )
  })
})
