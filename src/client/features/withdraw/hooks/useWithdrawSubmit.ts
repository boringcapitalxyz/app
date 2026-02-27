import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'

import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { signWalletSigningRequests } from '@/client/integrations/wallet/shared/signingRequests'

const SIGN_REJECT_PATTERNS = [
  /user rejected/i,
  /rejected the request/i,
  /denied/i,
  /declined/i,
  /cancelled/i,
  /canceled/i,
]

function normalizeError(err: unknown): Error {
  if (err instanceof Error) return err
  return new Error(String(err))
}

function isSignRejectError(err: Error): boolean {
  return SIGN_REJECT_PATTERNS.some((pattern) => pattern.test(err.message))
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
        throw normalizeError(err)
      }

      let signedMessages: Awaited<ReturnType<typeof signWalletSigningRequests>>
      try {
        signedMessages = await signWalletSigningRequests(
          wallet,
          prepared.signingRequests,
        )
      } catch (err) {
        const normalized = normalizeError(err)
        if (isSignRejectError(normalized)) {
          throw new Error('Signature rejected. Review and try again.')
        }
        throw normalized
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
        throw normalizeError(err)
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
