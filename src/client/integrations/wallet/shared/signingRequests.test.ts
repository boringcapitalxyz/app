import { describe, expect, it, vi } from 'vitest'

import { signWalletSigningRequest } from './signingRequests'

import { presentAppError } from '@/client/ui/state/errorPresenter'

describe('signWalletSigningRequest', () => {
  it('throws WALLET.SIGNING_REQUEST_INVALID_INTERNAL for invalid NEP413 requests', async () => {
    const wallet = {
      signMessage: vi.fn(),
    }

    let thrown: unknown
    try {
      await signWalletSigningRequest(wallet, {
        messageType: 'NEP413',
        message: 'hello',
      })
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeDefined()
    const presented = presentAppError(thrown)
    expect(presented.appError.machine.domain).toBe('WALLET')
    expect(presented.appError.machine.reason).toBe(
      'SIGNING_REQUEST_INVALID_INTERNAL',
    )
    expect(presented.message).toBe('Invalid NEP413 signing request.')
  })

  it('throws WALLET.SIGN_FAILED when the wallet returns the wrong signer type', async () => {
    const wallet = {
      signMessage: vi.fn().mockResolvedValue({
        chainType: 'solana',
        signature: new Uint8Array([1, 2, 3]),
      }),
    }

    let thrown: unknown
    try {
      await signWalletSigningRequest(wallet, {
        messageType: 'ERC191',
        message: 'hello',
      })
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeDefined()
    const presented = presentAppError(thrown)
    expect(presented.appError.machine.domain).toBe('WALLET')
    expect(presented.appError.machine.reason).toBe('SIGN_FAILED')
    expect(presented.message).toBe('EVM wallet signing failed.')
  })
})
