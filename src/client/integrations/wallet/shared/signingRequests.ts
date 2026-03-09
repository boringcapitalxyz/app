import { base64 } from '@scure/base'

import type { WalletContextValue } from '../context'
import {
  createWalletAppError,
  toWalletError,
} from '@/client/integrations/wallet/appError'

export type WalletSigningRequest =
  | { messageType: 'ERC191'; message: string }
  | { messageType: 'SOLANA'; message: string }
  | {
      messageType: 'NEP413'
      message: string
      recipient?: string | null
      nonce?: string | null
    }
  | {
      messageType: 'WEBAUTHN'
      challenge?: string | null
      payload?: string | null
    }

export type WalletSignedMessage =
  | { messageType: 'ERC191'; message: string; signature: string }
  | { messageType: 'SOLANA'; message: string; signature: string }
  | {
      messageType: 'NEP413'
      message: string
      recipient: string
      nonce: string
      publicKey: string
      signature: string
    }
  | {
      messageType: 'WEBAUTHN'
      payload: string
      signature: {
        signature: string
        clientDataJSON: string
        authenticatorData: string
      }
    }

type WalletSigner = Pick<WalletContextValue, 'signMessage'>

export async function signWalletSigningRequest(
  wallet: WalletSigner,
  req: WalletSigningRequest,
): Promise<WalletSignedMessage> {
  switch (req.messageType) {
    case 'ERC191': {
      const res = await wallet.signMessage({
        chainType: 'evm',
        message: req.message,
      })
      if (res.chainType !== 'evm') {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage: 'EVM wallet signing failed.',
          }),
        )
      }
      return {
        messageType: 'ERC191',
        message: req.message,
        signature: res.signature,
      }
    }

    case 'SOLANA': {
      const messageBytes = base64.decode(req.message)
      const res = await wallet.signMessage({
        chainType: 'solana',
        message: messageBytes,
      })
      if (res.chainType !== 'solana') {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage: 'Solana wallet signing failed.',
          }),
        )
      }
      return {
        messageType: 'SOLANA',
        message: req.message,
        signature: base64.encode(res.signature),
      }
    }

    case 'NEP413': {
      if (!req.recipient || !req.nonce) {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGNING_REQUEST_INVALID_INTERNAL',
            userMessage: 'Invalid NEP413 signing request.',
          }),
        )
      }

      const nonceBytes = base64.decode(req.nonce)
      const res = await wallet.signMessage({
        chainType: 'near',
        message: req.message,
        recipient: req.recipient,
        nonce: nonceBytes,
      })
      if (res.chainType !== 'near') {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage: 'NEAR wallet signing failed.',
          }),
        )
      }

      return {
        messageType: 'NEP413',
        message: req.message,
        recipient: req.recipient,
        nonce: req.nonce,
        publicKey: res.publicKey,
        signature: res.signature,
      }
    }

    case 'WEBAUTHN': {
      if (!req.challenge || !req.payload) {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGNING_REQUEST_INVALID_INTERNAL',
            userMessage: 'Invalid WebAuthn signing request.',
          }),
        )
      }

      const challengeBytes = base64.decode(req.challenge)
      const res = await wallet.signMessage({
        chainType: 'webauthn',
        challenge: challengeBytes,
      })
      if (res.chainType !== 'webauthn') {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage: 'Passkey signing failed.',
          }),
        )
      }

      return {
        messageType: 'WEBAUTHN',
        payload: req.payload,
        signature: {
          signature: base64.encode(res.signature.signature),
          clientDataJSON: base64.encode(res.signature.clientDataJSON),
          authenticatorData: base64.encode(res.signature.authenticatorData),
        },
      }
    }
  }
}

export async function signWalletSigningRequests(
  wallet: WalletSigner,
  requests: Array<WalletSigningRequest>,
): Promise<Array<WalletSignedMessage>> {
  const signed: Array<WalletSignedMessage> = []
  for (const request of requests) {
    signed.push(await signWalletSigningRequest(wallet, request))
  }
  return signed
}
