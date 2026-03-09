import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'

import {
  createClientAppError,
  normalizeAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { signWalletSigningRequests } from '@/client/integrations/wallet/shared/signingRequests'

function buildWalletSigningError(reason: 'SIGN_FAILED' | 'SIGN_REJECTED') {
  return toAppErrorError(
    createClientAppError({
      domain: 'WALLET',
      reason,
    }),
  )
}

function buildAmbiguousPublishError() {
  return toAppErrorError(
    createClientAppError({
      domain: 'ORDER',
      reason: 'PUBLISH_AMBIGUOUS',
    }),
  )
}

export function useWithdrawSubmit() {
  const trpc = useTRPC()
  const wallet = useWallet()

  const prepareMutation = useMutation({
    ...trpc.withdraw.prepare.mutationOptions(),
  })

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const submitWithdraw = useCallback(
    async (
      input: Parameters<typeof prepareMutation.mutateAsync>[0],
    ): Promise<Awaited<ReturnType<typeof prepareMutation.mutateAsync>>> => {
      let prepared: Awaited<ReturnType<typeof prepareMutation.mutateAsync>>
      try {
        prepared = await prepareMutation.mutateAsync(input)
      } catch (err) {
        throw toAppErrorError(normalizeAppError(err))
      }

      let signedMessages: Awaited<ReturnType<typeof signWalletSigningRequests>>
      try {
        signedMessages = await signWalletSigningRequests(
          wallet,
          prepared.signingRequests,
        )
      } catch (err) {
        const normalized = normalizeAppError(err)
        if (
          normalized.machine.domain === 'WALLET' &&
          normalized.machine.reason === 'SIGN_REJECTED'
        ) {
          throw buildWalletSigningError('SIGN_REJECTED')
        }
        throw buildWalletSigningError('SIGN_FAILED')
      }

      try {
        await publishMutation.mutateAsync({
          user: {
            userAddress: input.userAddress,
            userChainType: input.userChainType,
          },
          signedMessages,
          quoteHashes: prepared.quoteHashes,
        })
      } catch (err) {
        const normalized = normalizeAppError(err)
        if (
          normalized.machine.domain === 'ORDER' &&
          (normalized.machine.reason === 'NONCE_ALREADY_USED' ||
            normalized.machine.reason === 'PUBLISH_AMBIGUOUS')
        ) {
          throw buildAmbiguousPublishError()
        }
        throw toAppErrorError(normalizeAppError(err))
      }

      return prepared
    },
    [prepareMutation, publishMutation, wallet],
  )

  const reset = useCallback(() => {
    prepareMutation.reset()
    publishMutation.reset()
  }, [prepareMutation, publishMutation])

  return {
    prepareMutation,
    publishMutation,
    submitWithdraw,
    reset,
    isPending: prepareMutation.isPending || publishMutation.isPending,
  }
}
