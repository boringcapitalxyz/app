import { useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { ChainType } from '@/client/integrations/wallet'
import type { WalletSigningRequest } from '@/client/integrations/wallet/shared/signingRequests'
import type { Order } from '@/shared/domain/types'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import {
  createClientAppError,
  normalizeAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { signWalletSigningRequests } from '@/client/integrations/wallet/shared/signingRequests'

const ORDER_AUTH_LOADING_MESSAGE = 'Checking verification…'
const ORDER_LOGIN_REQUIRED_MESSAGE =
  'Verify your connected wallet to execute orders.'

type PreparedDraftKind = 'INVEST' | 'EXIT' | 'REBALANCE'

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

function buildDraftRecoveryMessage(
  kind: PreparedDraftKind | undefined,
): string {
  if (kind === 'EXIT') {
    return 'Close submission status is uncertain. Retry this close to resume the same prepared close draft instead of creating a conflicting new close.'
  }
  if (kind === 'REBALANCE') {
    return 'Rebalance submission status is uncertain. Retry this rebalance to resume the same prepared rebalance draft instead of creating a conflicting new rebalance.'
  }
  return 'Order submission status is uncertain. Retry to resume the same prepared draft instead of creating a conflicting new order.'
}

function hasMachineReason(
  error: unknown,
  domain: string,
  reason: string,
): boolean {
  const appError = normalizeAppError(error)
  return (
    appError.machine.domain === domain && appError.machine.reason === reason
  )
}

function buildLoginRequiredError(userMessage: string) {
  return toAppErrorError(
    createClientAppError({
      domain: 'AUTH',
      reason: 'LOGIN_REQUIRED',
      userMessage,
    }),
  )
}

function buildPublishAmbiguousError(kind: PreparedDraftKind | undefined) {
  return toAppErrorError(
    createClientAppError({
      domain: 'ORDER',
      reason: 'PUBLISH_AMBIGUOUS',
      userMessage: buildDraftRecoveryMessage(kind),
    }),
  )
}

function buildWalletSigningError(reason: 'SIGN_FAILED' | 'SIGN_REJECTED') {
  return toAppErrorError(
    createClientAppError({
      domain: 'WALLET',
      reason,
    }),
  )
}

function mapExecutionError(
  stage: 'prepare' | 'sign' | 'publish' | 'finalize',
  options?: {
    draftKind?: PreparedDraftKind
    ambiguous?: boolean
  },
) {
  return (
    err: unknown,
  ): Error & { appError: ReturnType<typeof normalizeAppError> } => {
    const normalized = normalizeAppError(err)

    if (stage === 'sign') {
      if (normalized.machine.domain === 'WALLET') {
        if (normalized.machine.reason === 'SIGN_REJECTED') {
          return buildWalletSigningError('SIGN_REJECTED')
        }
        if (normalized.machine.reason === 'SIGN_FAILED') {
          return toAppErrorError(normalized)
        }
      }

      return buildWalletSigningError('SIGN_FAILED')
    }

    if (stage === 'publish') {
      if (
        options?.ambiguous ||
        (normalized.machine.domain === 'ORDER' &&
          normalized.machine.reason === 'PUBLISH_AMBIGUOUS')
      ) {
        return buildPublishAmbiguousError(options?.draftKind)
      }
      return toAppErrorError(normalized)
    }

    if (stage === 'finalize') {
      if (
        options?.ambiguous ||
        (normalized.machine.domain === 'ORDER' &&
          normalized.machine.reason === 'PUBLISH_AMBIGUOUS')
      ) {
        return buildPublishAmbiguousError(options?.draftKind)
      }
      return toAppErrorError(normalized)
    }

    return toAppErrorError(normalized)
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

  const resolveAuthBlockError = useCallback(() => {
    if (auth.isLoading) {
      return buildLoginRequiredError(ORDER_AUTH_LOADING_MESSAGE)
    }
    if (!auth.isLoggedIn) {
      return buildLoginRequiredError(ORDER_LOGIN_REQUIRED_MESSAGE)
    }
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
      const authBlockedError = resolveAuthBlockError()
      if (authBlockedError) {
        throw authBlockedError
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
        const normalized = normalizeAppError(err)
        if (
          normalized.machine.domain === 'WALLET' &&
          normalized.machine.reason === 'SIGN_REJECTED'
        ) {
          const cancelBlockedError = resolveAuthBlockError()
          if (!cancelBlockedError) {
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

      let recoveredFromPublishDuplicate = false
      try {
        await publishMutation.mutateAsync({
          user: {
            userAddress: args.userAddress,
            userChainType: args.userChainType,
          },
          signedMessages,
          quoteHashes: [],
        })
      } catch (err) {
        const publishError = normalizeAppError(err)
        if (
          publishError.machine.domain === 'ORDER' &&
          publishError.machine.reason === 'NONCE_ALREADY_USED'
        ) {
          recoveredFromPublishDuplicate = true
        } else {
          throw mapExecutionError('publish', {
            draftKind,
            ambiguous:
              publishError.machine.domain === 'ORDER' &&
              publishError.machine.reason === 'PUBLISH_AMBIGUOUS',
          })(publishError)
        }
      }

      const finalizePreparedOrder = async (): Promise<Order> => {
        const finalizeBlockedError = resolveAuthBlockError()
        if (finalizeBlockedError) throw finalizeBlockedError

        const finalized = await finalizePreparedOrderMutation.mutateAsync({
          draftExecutionId: prepared.draftExecutionId,
        })
        return finalized.order
      }

      const commitFinalizedOrder = async (order: Order): Promise<Order> => {
        const orderSnapshotQuery =
          trpc.orders.getPersistedSnapshot.queryOptions({
            orderId: order.id,
          })

        queryClient.setQueryData<Order>(orderSnapshotQuery.queryKey, order)
        void queryClient.invalidateQueries({
          queryKey: orderSnapshotQuery.queryKey,
        })
        void queryClient
          .prefetchQuery(orderSnapshotQuery)
          .catch(() => undefined)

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
          hasMachineReason(finalizeError, 'ORDER', 'PUBLISH_AMBIGUOUS'),
      })(finalizeError)
    },
    [
      cancelPreparedOrderMutation,
      finalizePreparedOrderMutation,
      publishMutation,
      queryClient,
      resolveAuthBlockError,
      trpc.orders.getPersistedSnapshot,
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
