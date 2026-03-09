import { useCallback, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { ConnectorAction } from '@hot-labs/near-connect'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'

import type { DepositQuote, DepositToken } from '../types'

import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'
import { useNearWallet } from '@/client/integrations/near/wallet'
import {
  TGas,
  functionCallAction,
} from '@/client/integrations/wallet/chains/near/actions'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import {
  INTENTS_CONTRACT_ID,
  WRAP_NEAR_CONTRACT_ID,
} from '@/shared/near/constants'

const NEAR_GAS_RESERVE_YOCTO = 50_000_000_000_000_000_000_000n
const NEP141_PREFIX = 'nep141:'

function createDepositClientError(args: {
  domain: 'AUTH' | 'DEPOSIT' | 'ORDER' | 'VALIDATION' | 'WALLET'
  reason:
    | 'AMOUNT_REQUIRED'
    | 'BALANCE_INSUFFICIENT'
    | 'CONNECTED_ACCOUNT_MISMATCH'
    | 'NOT_CONNECTED'
    | 'PROVIDER_NOT_READY'
    | 'TRANSFER_ASSET_UNSUPPORTED'
    | 'VIEW_MODE_READ_ONLY'
  userMessage?: string
}) {
  return toAppErrorError(
    createClientAppError({
      domain: args.domain,
      reason: args.reason as never,
      userMessage: args.userMessage,
    }),
  )
}

export function useDepositSend({
  originToken,
}: {
  originToken: DepositToken | null
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const account = useAccount()
  const near = useNearWallet()
  const wallet = useWallet()

  const [walletError, setWalletError] = useState<PresentedAppError | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)

  const submitMutation = useMutation({
    ...trpc.deposit.submitDepositTx.mutationOptions(),
  })

  const resetSendState = useCallback(() => {
    setWalletError(null)
    setTxHash(null)
    submitMutation.reset()
  }, [submitMutation])

  const clearWalletError = useCallback(() => setWalletError(null), [])

  const submitHash = useCallback(
    (quote: DepositQuote, hash: string | undefined) => {
      if (!hash) return
      setTxHash(hash)
      submitMutation.mutate({
        txHash: hash,
        depositAddress: quote.depositAddress,
        nearSenderAccount: quote.intentsAccountId,
        memo: quote.depositMemo,
      })
    },
    [submitMutation],
  )

  const buildAutoTopUpTransaction = useCallback(
    async (
      missingAmountBase: bigint,
      intentsAccountId: string,
      tokenId: string,
    ): Promise<{ receiverId: string; actions: Array<ConnectorAction> }> => {
      if (!tokenId.startsWith(NEP141_PREFIX)) {
        throw createDepositClientError({
          domain: 'DEPOSIT',
          reason: 'TRANSFER_ASSET_UNSUPPORTED',
          userMessage: 'Auto top-up is only supported for NEP-141 assets.',
        })
      }

      const contractId = tokenId.slice(NEP141_PREFIX.length)

      const assetIds =
        tokenId === `nep141:${WRAP_NEAR_CONTRACT_ID}`
          ? ['near', tokenId]
          : [tokenId]

      const walletBalances = await queryClient.fetchQuery(
        trpc.wallet.getBalances.queryOptions({
          accountId: intentsAccountId,
          assetIds,
        }),
      )
      const balanceErrors = walletBalances.errors
      if (balanceErrors.length > 0) {
        throw toAppErrorError(balanceErrors[0].error)
      }

      const tokenBalance = BigInt(walletBalances.balances[tokenId])
      if (tokenId !== `nep141:${WRAP_NEAR_CONTRACT_ID}`) {
        if (tokenBalance < missingAmountBase) {
          throw createDepositClientError({
            domain: 'ORDER',
            reason: 'BALANCE_INSUFFICIENT',
            userMessage: 'Balance is insufficient to top up Intents.',
          })
        }

        return {
          receiverId: contractId,
          actions: [
            functionCallAction(
              'ft_transfer_call',
              {
                receiver_id: INTENTS_CONTRACT_ID,
                amount: missingAmountBase.toString(),
                msg: intentsAccountId,
              },
              50n * TGas,
              1n,
            ),
          ],
        }
      }

      const nearBalance = BigInt(walletBalances.balances.near)
      const nearAvailable =
        nearBalance > NEAR_GAS_RESERVE_YOCTO
          ? nearBalance - NEAR_GAS_RESERVE_YOCTO
          : 0n

      const wrapNeeded =
        missingAmountBase > tokenBalance ? missingAmountBase - tokenBalance : 0n
      if (wrapNeeded > nearAvailable) {
        throw createDepositClientError({
          domain: 'ORDER',
          reason: 'BALANCE_INSUFFICIENT',
          userMessage: 'Balance is insufficient to wrap and top up Intents.',
        })
      }

      const actions: Array<ConnectorAction> = []
      if (wrapNeeded > 0n) {
        actions.push(
          functionCallAction('near_deposit', {}, 10n * TGas, wrapNeeded),
        )
      }
      actions.push(
        functionCallAction(
          'ft_transfer_call',
          {
            receiver_id: INTENTS_CONTRACT_ID,
            amount: missingAmountBase.toString(),
            msg: intentsAccountId,
          },
          50n * TGas,
          1n,
        ),
      )

      return {
        receiverId: WRAP_NEAR_CONTRACT_ID,
        actions,
      }
    },
    [queryClient, trpc.wallet.getBalances],
  )

  const sendDeposit = useCallback(
    async (quote: DepositQuote | null) => {
      const q = quote
      if (!q) return

      setWalletError(null)
      setTxHash(null)

      try {
        if (!account.canMutate) {
          throw createDepositClientError({
            domain: 'AUTH',
            reason: 'VIEW_MODE_READ_ONLY',
          })
        }

        if (q.depositType === 'ORIGIN_CHAIN') {
          if (!wallet.isReady) {
            throw createDepositClientError({
              domain: 'WALLET',
              reason: 'PROVIDER_NOT_READY',
            })
          }
          if (!wallet.state.address || !wallet.state.chainType) {
            throw createDepositClientError({
              domain: 'WALLET',
              reason: 'NOT_CONNECTED',
              userMessage: 'Connect your wallet to submit the deposit.',
            })
          }

          const transferAssetId = originToken?.transferAssetId
          if (!transferAssetId) {
            throw createDepositClientError({
              domain: 'DEPOSIT',
              reason: 'TRANSFER_ASSET_UNSUPPORTED',
              userMessage: 'This origin-chain transfer asset is not supported.',
            })
          }

          // For committed quotes we always transfer the exact quoted input to
          // avoid accidental over-deposit leftovers.
          const amountBase = q.amountIn.trim()
          if (!amountBase) {
            throw createDepositClientError({
              domain: 'VALIDATION',
              reason: 'AMOUNT_REQUIRED',
            })
          }

          const res = await wallet.sendTransfer({
            assetId: transferAssetId,
            to: q.depositAddress,
            amount: amountBase,
            memo: q.depositMemo,
          })

          submitHash(q, res.hash)
          return
        }

        if (!near.accountId) {
          near.connect()
          return
        }

        if (near.accountId !== q.intentsAccountId) {
          throw createDepositClientError({
            domain: 'WALLET',
            reason: 'CONNECTED_ACCOUNT_MISMATCH',
            userMessage:
              'Connected wallet must match the active Intents account.',
          })
        }

        const intentsBalanceRes = await queryClient.fetchQuery(
          trpc.wallet.getIntentsTokenBalance.queryOptions({
            intentsAccountId: q.intentsAccountId,
            tokenId: q.originAssetId,
          }),
        )
        if (intentsBalanceRes.error) {
          throw toAppErrorError(intentsBalanceRes.error)
        }
        const intentsBalance = BigInt(intentsBalanceRes.balance)
        const requiredAmountBase = BigInt(q.amountIn)
        const missingAmountBase =
          requiredAmountBase > intentsBalance
            ? requiredAmountBase - intentsBalance
            : 0n

        const mtTransferAction = functionCallAction(
          'mt_transfer',
          {
            token_id: q.originAssetId,
            receiver_id: q.depositAddress,
            amount: q.amountIn,
          },
          30n * TGas,
          1n,
        )

        if (missingAmountBase > 0n) {
          const topUpTx = await buildAutoTopUpTransaction(
            missingAmountBase,
            q.intentsAccountId,
            q.originAssetId,
          )

          try {
            const outcomes = await near.signAndSendTransactions({
              transactions: [
                { receiverId: topUpTx.receiverId, actions: topUpTx.actions },
                {
                  receiverId: INTENTS_CONTRACT_ID,
                  actions: [mtTransferAction],
                },
              ],
            })

            const lastOutcome = (outcomes as any)?.[
              (outcomes as any)?.length - 1
            ]
            const hash = lastOutcome?.transaction?.hash as string | undefined
            submitHash(q, hash)
          } catch (err) {
            if (!(err instanceof TypeError)) throw err

            await near.signAndSendTransaction({
              receiverId: topUpTx.receiverId,
              actions: topUpTx.actions,
            })

            const outcome = await near.signAndSendTransaction({
              receiverId: INTENTS_CONTRACT_ID,
              actions: [mtTransferAction],
            })

            const hash = (outcome as any)?.transaction?.hash as
              | string
              | undefined
            submitHash(q, hash)
          }
        } else {
          const outcome = await near.signAndSendTransaction({
            receiverId: INTENTS_CONTRACT_ID,
            actions: [mtTransferAction],
          })

          const hash = (outcome as any)?.transaction?.hash as string | undefined
          submitHash(q, hash)
        }
      } catch (err) {
        setWalletError(presentAppError(err))
      }
    },
    [
      account.canMutate,
      buildAutoTopUpTransaction,
      near,
      originToken,
      queryClient,
      submitHash,
      submitMutation,
      trpc.wallet.getIntentsTokenBalance,
      wallet,
    ],
  )

  return {
    clearWalletError,
    near,
    resetSendState,
    sendDeposit,
    submitMutation,
    txHash,
    wallet,
    walletError,
    walletErrorMessage: walletError?.message ?? null,
  }
}
