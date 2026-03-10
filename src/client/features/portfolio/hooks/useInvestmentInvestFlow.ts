import { useCallback, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import type {
  InvestConfirmDialogProps,
  InvestConfirmExecutionState,
} from '../components/InvestConfirmDialog'

import type { BucketOrderConfirmArgs } from '@/client/features/orders'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { usePreparedOrderLifecycle } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { presentAppError } from '@/client/ui/state/errorPresenter'

function presentLocalExecutionError(
  args: Parameters<typeof createClientAppError>[0],
): PresentedAppError {
  return presentAppError(createClientAppError(args))
}

type UseInvestmentInvestFlowArgs = {
  investmentId: string
}

type UseInvestmentInvestFlowResult = {
  onOpenConfirm: (args: BucketOrderConfirmArgs) => void
  dialogProps: Omit<InvestConfirmDialogProps, 'linkedInvestmentId'>
}

export function useInvestmentInvestFlow(
  args: UseInvestmentInvestFlowArgs,
): UseInvestmentInvestFlowResult {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const [confirmState, setConfirmState] =
    useState<BucketOrderConfirmArgs | null>(null)
  const [executeError, setExecuteError] = useState<PresentedAppError | null>(
    null,
  )

  const prepareInvestMutation = useMutation({
    ...trpc.orders.prepareInvest.mutationOptions(),
  })
  const investPreparedExecution = usePreparedOrderExecution()
  const onInvestExecutionSuccess = useCallback(
    async (order: { investmentId: string }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: order.investmentId,
        }),
      })

      setConfirmState(null)
      setExecuteError(null)
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: order.investmentId },
      })
    },
    [navigate, queryClient, trpc.portfolio.getInvestmentPage],
  )
  const investLifecycle = usePreparedOrderLifecycle({
    onSuccess: onInvestExecutionSuccess,
  })

  const confirmBlockedReason = useMemo(() => {
    if (!account.canMutate) {
      return 'Read-only view mode is active. Close view mode to execute orders.'
    }
    if (auth.isLoading) return 'Checking verification…'
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to execute orders.'
    }
    return null
  }, [account.canMutate, auth.isLoading, auth.isLoggedIn])

  const onConfirm = useCallback(async () => {
    const state = confirmState
    if (!state) return

    setExecuteError(null)

    if (confirmBlockedReason) {
      return
    }

    if (!account.canMutate) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage:
            'Read-only view mode is active. Close view mode to execute orders.',
        }),
      )
      return
    }

    const signerChainType = state.inputs.signerChainType
    const connectedAddress =
      wallet.statesByChain[signerChainType]?.address ?? null
    if (!connectedAddress) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
          userMessage: 'Connect your wallet to execute.',
        }),
      )
      return
    }

    const normalizedConnected =
      signerChainType === 'solana' || signerChainType === 'webauthn'
        ? connectedAddress
        : connectedAddress.toLowerCase()
    const normalizedExpected =
      signerChainType === 'solana' || signerChainType === 'webauthn'
        ? state.inputs.signerAddress
        : state.inputs.signerAddress.toLowerCase()

    if (normalizedConnected !== normalizedExpected) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'CONNECTED_ACCOUNT_MISMATCH',
          userMessage: 'Connected wallet changed. Please review again.',
        }),
      )
      return
    }

    const executionResult = await investLifecycle.start(async () => {
      return await investPreparedExecution.executePreparedOrder({
        userAddress: connectedAddress,
        userChainType: signerChainType,
        prepareDraft: async () =>
          await prepareInvestMutation.mutateAsync({
            investmentId: state.inputs.investmentId ?? args.investmentId,
            funding: state.inputs.funding,
            spendAmount: state.inputs.spendAmount,
            slippageBps: state.inputs.slippageBps,
          }),
        invalidateQueryKeys: [
          trpc.portfolio.getInvestmentPage.queryKey({
            investmentId: args.investmentId,
          }),
        ],
      })
    })

    if (!executionResult.ok) {
      setExecuteError(executionResult.error)
    }
  }, [
    account.canMutate,
    args.investmentId,
    confirmBlockedReason,
    confirmState,
    investLifecycle,
    investPreparedExecution,
    prepareInvestMutation,
    trpc.portfolio.getInvestmentPage,
    wallet,
  ])

  const onClose = useCallback(() => {
    if (investLifecycle.isDismissLocked) return
    setConfirmState(null)
    setExecuteError(null)
    investLifecycle.reset()
  }, [investLifecycle])

  const onOpenConfirm = useCallback(
    (next: BucketOrderConfirmArgs) => {
      setExecuteError(null)
      investLifecycle.reset()
      setConfirmState(next)
    },
    [investLifecycle],
  )

  const execution: InvestConfirmExecutionState | null =
    investLifecycle.phase === 'IDLE' || investLifecycle.phase === 'SUBMITTING'
      ? null
      : {
          phase: investLifecycle.phase,
          orderId: investLifecycle.orderId,
          status: investLifecycle.status,
          updatedAt: investLifecycle.updatedAt,
          isRefreshing: investLifecycle.isRefreshing,
          error: investLifecycle.error,
        }

  return {
    onOpenConfirm,
    dialogProps: {
      confirmState,
      onClose,
      onConfirm: () => {
        void onConfirm()
      },
      isSubmitting:
        prepareInvestMutation.isPending || investPreparedExecution.isPending,
      confirmBlockedReason,
      error: executeError ?? investLifecycle.error,
      execution,
    },
  }
}
