import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  getWithdrawStatus,
  prepareWithdraw,
  previewWithdraw,
} from './withdrawFlow'

const {
  getOneClickTokenListMock,
  getIntentsBalanceMock,
  oneClickQuoteMock,
  oneClickStatusMock,
} = vi.hoisted(() => ({
  getOneClickTokenListMock: vi.fn(),
  getIntentsBalanceMock: vi.fn(),
  oneClickQuoteMock: vi.fn(),
  oneClickStatusMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/wallet', () => ({
  getIntentsBalance: getIntentsBalanceMock,
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: oneClickStatusMock,
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: vi.fn(),
}))

beforeAll(async () => {
  process.env.ONECLICK_BASE_URL = 'https://example.com'

  const { resetServerEnvForTests } = await import('@/server/env')
  resetServerEnvForTests()
})

afterEach(() => {
  vi.restoreAllMocks()
  getOneClickTokenListMock.mockReset()
  getIntentsBalanceMock.mockReset()
  oneClickQuoteMock.mockReset()
  oneClickStatusMock.mockReset()
})

function mockTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:usdc.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      decimals: 6,
      blockchain: 'eth',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    },
  ])
}

function mockDryQuote() {
  oneClickQuoteMock.mockResolvedValue({
    correlationId: 'cid_preview_1',
    timestamp: '2026-01-01T00:00:00.000Z',
    signature: 'sig_preview_1',
    quote: {
      amountIn: '1000000',
      amountInFormatted: '1',
      amountInUsd: '1',
      amountOut: '990000',
      amountOutFormatted: '0.99',
      amountOutUsd: '0.99',
      minAmountOut: '980000',
      timeEstimate: 25,
    },
  })
}

function mockPreparedQuote() {
  oneClickQuoteMock.mockResolvedValue({
    correlationId: 'cid_prepare_1',
    timestamp: '2026-01-01T00:00:00.000Z',
    signature: 'sig_prepare_1',
    quote: {
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
      amountIn: '1000000',
      amountInFormatted: '1',
      amountInUsd: '1',
      amountOut: '990000',
      amountOutFormatted: '0.99',
      amountOutUsd: '0.99',
      minAmountOut: '980000',
      timeEstimate: 25,
    },
  })
}

describe('withdrawFlow', () => {
  it('preview uses dry=true and keeps the 1Click INTENTS request shape', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    mockDryQuote()

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dry: true,
        swapType: 'EXACT_INPUT',
        depositType: 'INTENTS',
        refundType: 'INTENTS',
        recipientType: 'DESTINATION_CHAIN',
      }),
    )
    expect(result.depositAddress).toBeUndefined()
    expect(result.depositMemo).toBeUndefined()
    expect(result.quoteRequest.dry).toBe(true)
  })

  it('prepare uses dry=false and returns a status key from the wet quote', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    mockPreparedQuote()

    const result = await prepareWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
      userAddress: 'alice.near',
      userChainType: 'near',
    })

    expect(oneClickQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dry: false,
        swapType: 'EXACT_INPUT',
        depositType: 'INTENTS',
        refundType: 'INTENTS',
        recipientType: 'DESTINATION_CHAIN',
      }),
    )
    expect(result.preview.quoteRequest.dry).toBe(false)
    expect(result.preview.depositAddress).toBe('deposit.near')
    expect(result.statusKey).toEqual({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })
    expect(result.signingRequests).toHaveLength(1)
    expect(result.signingRequests[0]?.messageType).toBe('NEP413')
  })

  it('same-asset NEAR withdraw still routes through 1Click quoting', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    mockDryQuote()

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId: 'nep141:usdc.near',
      destinationChain: 'near',
      amount: '1',
      recipient: 'alice.near',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    expect(oneClickQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dry: true,
        destinationAsset: 'nep141:usdc.near',
        recipient: 'alice.near',
      }),
    )
    expect(result.destinationChain).toBe('near')
  })

  it('reads withdraw status using depositAddress and depositMemo', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_status_1',
      status: 'PROCESSING',
      updatedAt: '2026-01-01T00:02:00.000Z',
      swapDetails: {
        amountOutFormatted: '0.99',
      },
    })

    const result = await getWithdrawStatus({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })

    expect(oneClickStatusMock).toHaveBeenCalledWith({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })
    expect(result.status).toBe('PROCESSING')
    expect(result.updatedAt).toBe('2026-01-01T00:02:00.000Z')
  })

  it('omits depositMemo from status polling when none is present', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_status_2',
      status: 'PENDING_DEPOSIT',
      updatedAt: '2026-01-01T00:03:00.000Z',
    })

    await getWithdrawStatus({
      depositAddress: 'deposit.near',
    })

    expect(oneClickStatusMock).toHaveBeenCalledWith({
      depositAddress: 'deposit.near',
    })
  })
})
