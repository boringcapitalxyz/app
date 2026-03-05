import { useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { ChainType } from '@/client/integrations/wallet'
import type { WalletSigningRequest } from '@/client/integrations/wallet/shared/signingRequests'
import type { Order } from '@/shared/domain/types'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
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

const ORDER_AUTH_LOADING_MESSAGE = 'Checking verification…'
const ORDER_LOGIN_REQUIRED_MESSAGE =
  'Verify your connected wallet to execute orders.'

type PreparedDraftKind = 'INVEST' | 'EXIT'

type PreparedDraftResponse = {
  draftExecutionId: string
  signingRequests: Array<{ legIndex: number } & WalletSigningRequest>
  draftMeta?: {
    kind: PreparedDraftKind
  }
}

type SupportedOrderChainType = Extract<
  ChainType,
  'evm' | 'solana' | 'near' | 'webauthn'
>

type ExecutePreparedOrderArgs = {
  prepareDraft: () => Promise<PreparedDraftResponse>
  userAddress: string
  userChainType: SupportedOrderChainType
  invalidateQueryKeys?: Array<ReadonlyArray<unknown>>
  onSuccess?: (order: Order) => void | Promise<void>
}

function normalizeError(err: unknown): Error {
  if (err instanceof Error) return err
  return new Error(String(err))
}

function isSignRejectError(err: Error): boolean {
  return SIGN_REJECT_PATTERNS.some((pattern) => pattern.test(err.message))
}

const PUBLISH_DUPLICATE_PATTERNS = [
  /nonce[_\s-]?used/i,
  /already[_\s-]?used/i,
  /duplicate/i,
  /already submitted/i,
  /already published/i,
]

const AMBIGUOUS_EXECUTION_PATTERNS = [
  /timeout/i,
  /timed out/i,
  /network/i,
  /relay unavailable/i,
  /failed to fetch/i,
  /gateway/i,
  /temporarily unavailable/i,
  /connection reset/i,
  /econnreset/i,
  /etimedout/i,
  /nonce[_\s-]?used/i,
  /already[_\s-]?used/i,
]

function isPublishDuplicateOrAlreadyUsedError(err: Error): boolean {
  return PUBLISH_DUPLICATE_PATTERNS.some((pattern) => pattern.test(err.message))
}

function isAmbiguousExecutionError(err: Error): boolean {
  return AMBIGUOUS_EXECUTION_PATTERNS.some((pattern) =>
    pattern.test(err.message),
  )
}

function buildDraftRecoveryMessage(
  kind: PreparedDraftKind | undefined,
): string {
  if (kind === 'EXIT') {
    return 'Close submission status is uncertain. Retry this close to resume the same prepared close draft instead of creating a conflicting new close.'
  }
  return 'Order submission status is uncertain. Retry to resume the same prepared draft instead of creating a conflicting new order.'
}

function mapExecutionError(
  stage: 'prepare' | 'sign' | 'publish' | 'finalize',
  options?: {
    draftKind?: PreparedDraftKind
    ambiguous?: boolean
  },
) {
  return (err: unknown): Error => {
    const normalized = normalizeError(err)

    if (stage === 'sign') {
      if (isSignRejectError(normalized)) {
        return new Error('Signature rejected. Review and try again.')
      }
      return new Error(normalized.message || 'Wallet signing failed.')
    }

    if (stage === 'publish') {
      if (options?.ambiguous || isAmbiguousExecutionError(normalized)) {
        return new Error(buildDraftRecoveryMessage(options?.draftKind))
      }
      return new Error(normalized.message || 'Failed to publish intents.')
    }

    if (stage === 'finalize') {
      if (/quote expired/i.test(normalized.message)) {
        return new Error('Quote expired, please review again.')
      }
      if (
        /state changed/i.test(normalized.message) ||
        /already in progress/i.test(normalized.message)
      ) {
        return new Error(
          'Order already in progress or investment state changed. Refresh and try again.',
        )
      }
      if (options?.ambiguous || isAmbiguousExecutionError(normalized)) {
        return new Error(buildDraftRecoveryMessage(options?.draftKind))
      }
      return new Error(normalized.message || 'Failed to finalize order.')
    }

    return new Error(normalized.message || 'Failed to prepare order.')
  }
}

export function usePreparedOrderExecution() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const wallet = useWallet()
  const auth = useAppAuth()

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const finalizePreparedOrderMutation = useMutation({
    ...trpc.orders.finalizePreparedOrder.mutationOptions(),
  })

  const cancelPreparedOrderMutation = useMutation({
    ...trpc.orders.cancelPreparedOrder.mutationOptions(),
  })

  const resolveAuthBlockReason = useCallback((): string | null => {
    if (auth.isLoading) return ORDER_AUTH_LOADING_MESSAGE
    if (!auth.isLoggedIn) return ORDER_LOGIN_REQUIRED_MESSAGE
    return null
  }, [auth.isLoading, auth.isLoggedIn])

  const reset = useCallback(() => {
    publishMutation.reset()
    finalizePreparedOrderMutation.reset()
    cancelPreparedOrderMutation.reset()
  }, [
    cancelPreparedOrderMutation,
    finalizePreparedOrderMutation,
    publishMutation,
  ])

  const executePreparedOrder = useCallback(
    async (args: ExecutePreparedOrderArgs): Promise<Order> => {
      const authBlockedReason = resolveAuthBlockReason()
      if (authBlockedReason) {
        throw new Error(authBlockedReason)
      }

      let prepared: PreparedDraftResponse
      try {
        prepared = await args.prepareDraft()
      } catch (err) {
        throw mapExecutionError('prepare')(err)
      }
      const draftKind = prepared.draftMeta?.kind

      let signedMessages: Awaited<ReturnType<typeof signWalletSigningRequests>>
      try {
        signedMessages = await signWalletSigningRequests(
          wallet,
          prepared.signingRequests,
        )
      } catch (err) {
        const normalized = normalizeError(err)
        if (isSignRejectError(normalized)) {
          const cancelBlockedReason = resolveAuthBlockReason()
          if (!cancelBlockedReason) {
            try {
              await cancelPreparedOrderMutation.mutateAsync({
                draftExecutionId: prepared.draftExecutionId,
              })
            } catch {
              // Best-effort cleanup only; preserve original rejection semantics.
            }
          }
        }

        throw mapExecutionError('sign')(normalized)
      }

      let publishIntentHashes: Array<string> | undefined
      let recoveredFromPublishDuplicate = false
      try {
        const publishResult = await publishMutation.mutateAsync({
          user: {
            userAddress: args.userAddress,
            userChainType: args.userChainType,
          },
          signedMessages,
          quoteHashes: [],
        })
        publishIntentHashes = publishResult.intentHashes
      } catch (err) {
        const publishError = normalizeError(err)
        if (isPublishDuplicateOrAlreadyUsedError(publishError)) {
          recoveredFromPublishDuplicate = true
        } else {
          throw mapExecutionError('publish', {
            draftKind,
            ambiguous: isAmbiguousExecutionError(publishError),
          })(publishError)
        }
      }

      const finalizePreparedOrder = async (): Promise<Order> => {
        const finalizeBlockedReason = resolveAuthBlockReason()
        if (finalizeBlockedReason) throw new Error(finalizeBlockedReason)

        const finalizeInput =
          publishIntentHashes === undefined
            ? {
                draftExecutionId: prepared.draftExecutionId,
              }
            : {
                draftExecutionId: prepared.draftExecutionId,
                publishIntentHashes,
              }

        const finalized =
          await finalizePreparedOrderMutation.mutateAsync(finalizeInput)
        return finalized.order
      }

      const commitFinalizedOrder = async (order: Order): Promise<Order> => {
        const pollStatusQuery = trpc.orders.pollStatus.queryOptions({
          orderId: order.id,
        })

        queryClient.setQueryData<Order>(pollStatusQuery.queryKey, order)
        void queryClient.invalidateQueries({
          queryKey: pollStatusQuery.queryKey,
        })
        void queryClient.prefetchQuery(pollStatusQuery).catch(() => undefined)

        for (const queryKey of args.invalidateQueryKeys ?? []) {
          void queryClient.invalidateQueries({ queryKey })
        }

        await args.onSuccess?.(order)
        return order
      }

      let finalizeError: unknown
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const finalizedOrder = await finalizePreparedOrder()
          return await commitFinalizedOrder(finalizedOrder)
        } catch (err) {
          finalizeError = err
        }
      }

      throw mapExecutionError('finalize', {
        draftKind,
        ambiguous:
          recoveredFromPublishDuplicate ||
          isAmbiguousExecutionError(normalizeError(finalizeError)),
      })(finalizeError)
    },
    [
      cancelPreparedOrderMutation,
      finalizePreparedOrderMutation,
      publishMutation,
      queryClient,
      resolveAuthBlockReason,
      trpc.orders.pollStatus,
      wallet,
    ],
  )

  const isPending =
    publishMutation.isPending ||
    finalizePreparedOrderMutation.isPending ||
    cancelPreparedOrderMutation.isPending

  return {
    executePreparedOrder,
    isPending,
    reset,
    publishError: publishMutation.error,
    finalizeError: finalizePreparedOrderMutation.error,
    cancelError: cancelPreparedOrderMutation.error,
  }
}
