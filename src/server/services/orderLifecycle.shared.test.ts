import { describe, expect, it } from 'vitest'

import { buildSigningRequests } from './orderLifecycle.shared'
import type { UserChainType } from './orderLifecycle.types'
import type { Order } from '@/shared/domain/types'

type SigningRequest = ReturnType<typeof buildSigningRequests>[number]

type ParsedSigningPayload = {
  deadline: string
  intents?: Array<{
    intent: string
    receiver_id?: string
    tokens?: Record<string, string>
  }>
  signer_id: string
}

const DEADLINE_ISO = '2026-01-15T12:00:00.000Z'
const INTENTS_ACCOUNT_ID = 'alice.near' as Parameters<
  typeof buildSigningRequests
>[0]['intentsAccountId']
const CHAIN_TYPES: Array<UserChainType> = ['evm', 'solana', 'near', 'webauthn']

function makeSwapLeg(
  overrides: Partial<Order['swapLegs'][number]> = {},
): Order['swapLegs'][number] {
  return {
    destinationAssetId: 'nep141:btc.omft.near',
    depositAddress: 'deposit.near',
    depositType: 'INTENTS',
    fundingTokenId: 'nep141:usdt.tether-token.near',
    amountIn: '1000000',
    amountInFormatted: '1',
    minAmountOut: '950000',
    amountOutFormatted: '0.95',
    status: 'PENDING_DEPOSIT',
    ...overrides,
  }
}

function parseSigningPayload(request: SigningRequest): ParsedSigningPayload {
  switch (request.messageType) {
    case 'ERC191':
      return JSON.parse(request.message) as ParsedSigningPayload
    case 'SOLANA': {
      const payload = Buffer.from(request.message, 'base64').toString('utf8')
      return JSON.parse(payload) as ParsedSigningPayload
    }
    case 'NEP413':
      return JSON.parse(request.message) as ParsedSigningPayload
    case 'WEBAUTHN': {
      if (!request.payload) {
        throw new Error('Missing WEBAUTHN payload')
      }
      return JSON.parse(request.payload) as ParsedSigningPayload
    }
  }
}

describe('buildSigningRequests', () => {
  it.each(CHAIN_TYPES)(
    'returns one aggregated signing request for multi-leg input (%s)',
    (userChainType) => {
      const swapLegs: Order['swapLegs'] = [
        makeSwapLeg({
          depositAddress: 'deposit-a.near',
          fundingTokenId: undefined,
          amountIn: '111',
        }),
        makeSwapLeg({
          depositAddress: 'deposit-b.near',
          fundingTokenId: 'nep141:usdc.fakes.near',
          amountIn: '222',
        }),
        makeSwapLeg({
          depositAddress: 'deposit-c.near',
          fundingTokenId: 'sol:usdc',
          amountIn: '333',
        }),
      ]

      const signingRequests = buildSigningRequests({
        swapLegs,
        fallbackFundingTokenId: 'nep141:fallback.near',
        intentsAccountId: INTENTS_ACCOUNT_ID,
        deadlineIso: DEADLINE_ISO,
        userChainType,
      })

      expect(signingRequests).toHaveLength(1)
      expect(signingRequests[0]?.legIndex).toBe(0)

      const payload = parseSigningPayload(signingRequests[0])
      expect(payload.signer_id).toBe(INTENTS_ACCOUNT_ID)
      expect(payload.deadline).toBe(DEADLINE_ISO)
      expect(payload.intents).toEqual([
        {
          intent: 'transfer',
          receiver_id: 'deposit-a.near',
          tokens: { 'nep141:fallback.near': '111' },
        },
        {
          intent: 'transfer',
          receiver_id: 'deposit-b.near',
          tokens: { 'nep141:usdc.fakes.near': '222' },
        },
        {
          intent: 'transfer',
          receiver_id: 'deposit-c.near',
          tokens: { 'sol:usdc': '333' },
        },
      ])
    },
  )

  it.each(CHAIN_TYPES)(
    'keeps single-leg behavior at one signing request (%s)',
    (userChainType) => {
      const signingRequests = buildSigningRequests({
        swapLegs: [
          makeSwapLeg({
            depositAddress: 'deposit-single.near',
            fundingTokenId: 'nep141:usdt.tether-token.near',
            amountIn: '999',
          }),
        ],
        fallbackFundingTokenId: 'nep141:fallback.near',
        intentsAccountId: INTENTS_ACCOUNT_ID,
        deadlineIso: DEADLINE_ISO,
        userChainType,
      })

      expect(signingRequests).toHaveLength(1)
      expect(signingRequests[0]?.legIndex).toBe(0)

      const payload = parseSigningPayload(signingRequests[0])
      expect(payload.intents).toEqual([
        {
          intent: 'transfer',
          receiver_id: 'deposit-single.near',
          tokens: { 'nep141:usdt.tether-token.near': '999' },
        },
      ])
    },
  )
})
