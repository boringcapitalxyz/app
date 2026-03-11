import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BucketOrderConversionModal } from './BucketOrderConversionModal'

import type { ReactNode } from 'react'
import type { DepositToken } from '@/client/features/deposit'
import type { WithdrawPreview } from '@/client/features/withdraw/types'

let walletMock: any
let accountMock: any
let requestPreviewMock: any
let previewMutationMock: any
let submitWithdrawMock: any
let submitResetMock: any

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => walletMock,
  useAccount: () => accountMock,
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawPreview', () => ({
  useWithdrawPreview: () => ({
    previewMutation: previewMutationMock,
    requestPreview: requestPreviewMock,
  }),
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawSubmit', () => ({
  useWithdrawSubmit: () => ({
    isPending: false,
    submitWithdraw: submitWithdrawMock,
    reset: submitResetMock,
  }),
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawStatus', () => ({
  useWithdrawStatus: () => ({
    statusText: null,
    status: null,
    statusQuery: { isLoading: false },
    isTerminal: false,
    refreshStatus: vi.fn(),
  }),
}))

vi.mock('@/client/ui/components/Modal', () => ({
  Modal: ({
    isOpen,
    children,
    title,
  }: {
    isOpen: boolean
    children: ReactNode
    title: string
  }) =>
    isOpen ? (
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    ) : null,
}))

vi.mock('@/client/ui/components/TokenAmount', () => ({
  TokenAmount: ({ value }: { value: string }) => <>{value}</>,
}))

function buildToken(overrides?: Partial<DepositToken>): DepositToken {
  return {
    id: 'nep141:xrp.omft.near',
    symbol: 'XRP',
    decimals: 6,
    blockchain: 'xrp',
    ...overrides,
  }
}

function buildPreview(overrides?: Partial<WithdrawPreview>): WithdrawPreview {
  return {
    correlationId: 'corr-1',
    signature: 'signature',
    deadline: '2026-03-01T00:00:00.000Z',
    depositAddress: 'intents.near',
    amountIn: '1000000',
    amountInFormatted: '1',
    amountOut: '999000',
    amountOutFormatted: '0.999',
    minAmountOut: '998500',
    timeEstimateSec: 0,
    originAssetId: 'nep141:xrp.omft.near',
    destinationAssetId: 'nep141:xrp.omft.near',
    destinationChain: 'near',
    quoteRequest: {},
    ...overrides,
  }
}

describe('BucketOrderConversionModal', () => {
  beforeEach(() => {
    walletMock = {
      state: {
        address: 'alice.near',
        chainType: 'near',
      },
    }
    accountMock = { canMutate: true }
    requestPreviewMock = vi.fn().mockResolvedValue(buildPreview())
    previewMutationMock = {
      data: buildPreview(),
      isPending: false,
      reset: vi.fn(),
    }
    submitWithdrawMock = vi.fn()
    submitResetMock = vi.fn()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('runs close cleanup once per open->closed transition', () => {
    const onClose = vi.fn()
    const onConverted = vi.fn().mockResolvedValue(undefined)
    const sourceToken = buildToken()
    const destinationToken = buildToken({ blockchain: 'near' })

    const { rerender } = render(
      <BucketOrderConversionModal
        isOpen={true}
        sourceToken={sourceToken}
        destinationToken={destinationToken}
        amount="1"
        slippageBps={50}
        intentsAccountId="alice.near"
        onClose={onClose}
        onConverted={onConverted}
      />,
    )

    const previewResetBaseline = previewMutationMock.reset.mock.calls.length
    const submitResetBaseline = submitResetMock.mock.calls.length

    rerender(
      <BucketOrderConversionModal
        isOpen={false}
        sourceToken={sourceToken}
        destinationToken={destinationToken}
        amount="1"
        slippageBps={50}
        intentsAccountId="alice.near"
        onClose={onClose}
        onConverted={onConverted}
      />,
    )

    expect(previewMutationMock.reset).toHaveBeenCalledTimes(
      previewResetBaseline + 1,
    )
    expect(submitResetMock).toHaveBeenCalledTimes(submitResetBaseline + 1)

    rerender(
      <BucketOrderConversionModal
        isOpen={false}
        sourceToken={sourceToken}
        destinationToken={destinationToken}
        amount="1"
        slippageBps={50}
        intentsAccountId="alice.near"
        onClose={onClose}
        onConverted={onConverted}
      />,
    )

    expect(previewMutationMock.reset).toHaveBeenCalledTimes(
      previewResetBaseline + 1,
    )
    expect(submitResetMock).toHaveBeenCalledTimes(submitResetBaseline + 1)
  })

  it('starts conversion status polling after prepare instead of closing immediately', async () => {
    submitWithdrawMock.mockResolvedValue({
      preview: buildPreview(),
      signingRequests: [],
      quoteHashes: [],
      statusKey: {
        depositAddress: 'deposit.near',
        depositMemo: 'memo-1',
      },
    })

    const onClose = vi.fn()
    const onConverted = vi.fn().mockResolvedValue(undefined)

    render(
      <BucketOrderConversionModal
        isOpen={true}
        sourceToken={buildToken()}
        destinationToken={buildToken({ blockchain: 'near' })}
        amount="1"
        slippageBps={50}
        intentsAccountId="alice.near"
        onClose={onClose}
        onConverted={onConverted}
      />,
    )

    screen.getByText('0.9985')
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(submitWithdrawMock).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationChain: 'near',
      }),
    )
    screen.getByText('Conversion Status')
    expect(onConverted).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})
