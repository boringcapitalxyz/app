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
  vi.unstubAllGlobals()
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

describe('withdrawFlow', () => {
  it('builds preview quote with recipientType in quote request', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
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

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    expect(result.amountIn).toBe('1000000')
    expect(result.amountOutFormatted).toBe('0.99')
    expect(result.quoteRequest.recipientType).toBe('DESTINATION_CHAIN')
  })

  it('prepare returns signing requests for publish', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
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

    expect(result.signingRequests).toHaveLength(1)
    expect(result.signingRequests[0]?.messageType).toBe('NEP413')
    expect(result.statusKey.depositAddress).toBe('deposit.near')
  })

  it('reads withdraw status from oneclick', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_2',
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
})
