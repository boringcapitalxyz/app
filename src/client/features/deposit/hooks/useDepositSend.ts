import { useCallback, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { ConnectorAction } from '@hot-labs/near-connect'

import type { DepositQuote, DepositToken } from '../types'

import { useNearWallet } from '@/client/integrations/near/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import {
  INTENTS_CONTRACT_ID,
  WRAP_NEAR_CONTRACT_ID,
} from '@/shared/near/constants'

const TGas = 1_000_000_000_000n
const NEAR_GAS_RESERVE_YOCTO = 50_000_000_000_000_000_000_000n
const NEP141_PREFIX = 'nep141:'

function functionCallAction(
  methodName: string,
  args: object,
  gas: bigint,
  deposit: bigint,
): ConnectorAction {
  return {
    type: 'FunctionCall',
    params: {
      methodName,
      args,
      gas: gas.toString(),
      deposit: deposit.toString(),
    },
  }
}

export function useDepositSend({
  originToken,
}: {
  originToken: DepositToken | null
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const near = useNearWallet()
  const wallet = useWallet()

  const [walletError, setWalletError] = useState<string | null>(null)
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

  const buildAutoTopUpTransaction = useCallback(
    async (
      missingAmountBase: bigint,
      intentsAccountId: string,
      tokenId: string,
    ): Promise<{ receiverId: string; actions: Array<ConnectorAction> }> => {
      if (!tokenId.startsWith(NEP141_PREFIX)) {
        throw new Error(`Auto top-up unsupported for token: ${tokenId}`)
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

      const tokenBalance = BigInt(walletBalances.balances[tokenId])
      if (tokenId !== `nep141:${WRAP_NEAR_CONTRACT_ID}`) {
        if (tokenBalance < missingAmountBase) {
          throw new Error('Insufficient token balance to top up Intents')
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
        throw new Error('Insufficient NEAR to wrap and top up Intents')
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
    async (quote: DepositQuote | null, opts?: { amountBase?: string }) => {
      const q = quote
      if (!q) return

      setWalletError(null)
      setTxHash(null)

      try {
        if (q.depositType === 'ORIGIN_CHAIN') {
          if (!wallet.isReady) throw new Error('Wallet provider not ready')
          if (!wallet.state.address || !wallet.state.chainType) {
            throw new Error('Connect your wallet to submit the deposit.')
          }

          const transferAssetId = originToken?.transferAssetId
          if (!transferAssetId) {
            throw new Error('Unsupported origin-chain transfer asset.')
          }

          const amountBase = opts?.amountBase?.trim() || q.amountIn
          if (!amountBase) {
            throw new Error('Missing transfer amount.')
          }

          const res = await wallet.sendTransfer({
            assetId: transferAssetId,
            to: q.depositAddress,
            amount: amountBase,
            memo: q.depositMemo,
          })

          setTxHash(res.hash)
          submitMutation.mutate({
            txHash: res.hash,
            depositAddress: q.depositAddress,
            nearSenderAccount: q.intentsAccountId,
            memo: q.depositMemo,
          })
          return
        }

        if (!near.accountId) {
          near.connect()
          return
        }

        if (near.accountId !== q.intentsAccountId) {
          throw new Error(`Connected wallet must be ${q.intentsAccountId}`)
        }

        const intentsBalanceRes = await queryClient.fetchQuery(
          trpc.wallet.getIntentsTokenBalance.queryOptions({
            intentsAccountId: q.intentsAccountId,
            tokenId: q.originAssetId,
          }),
        )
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
            if (hash) {
              setTxHash(hash)
              submitMutation.mutate({
                txHash: hash,
                depositAddress: q.depositAddress,
                nearSenderAccount: q.intentsAccountId,
                memo: q.depositMemo,
              })
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const multiTxUnsupported =
              err instanceof TypeError ||
              /signAndSendTransactions|not supported|not a function/i.test(msg)

            if (!multiTxUnsupported) throw err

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
            if (hash) {
              setTxHash(hash)
              submitMutation.mutate({
                txHash: hash,
                depositAddress: q.depositAddress,
                nearSenderAccount: q.intentsAccountId,
                memo: q.depositMemo,
              })
            }
          }
        } else {
          const outcome = await near.signAndSendTransaction({
            receiverId: INTENTS_CONTRACT_ID,
            actions: [mtTransferAction],
          })

          const hash = (outcome as any)?.transaction?.hash as string | undefined
          if (hash) {
            setTxHash(hash)
            submitMutation.mutate({
              txHash: hash,
              depositAddress: q.depositAddress,
              nearSenderAccount: q.intentsAccountId,
              memo: q.depositMemo,
            })
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setWalletError(msg)
      }
    },
    [
      buildAutoTopUpTransaction,
      near,
      originToken,
      queryClient,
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
  }
}
