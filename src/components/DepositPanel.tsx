import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { ConnectorAction } from '@hot-labs/near-connect'
import type { Order, OrderStatus } from '@/domain/types'
import { INTENTS_CONTRACT_ID, WRAP_NEAR_CONTRACT_ID } from '@/integrations/near/constants'
import { useNearWallet } from '@/integrations/near/wallet'
import { useTRPC } from '@/integrations/trpc/react'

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

function canSubmitDeposit(status: OrderStatus) {
  return (
    status === 'PENDING_DEPOSIT' ||
    status === 'INCOMPLETE_DEPOSIT' ||
    status === 'FAILED' ||
    status === 'REFUNDED'
  )
}

export function DepositPanel({ order }: { order: Order }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const near = useNearWallet()

  const [txHash, setTxHash] = useState('')
  const [walletError, setWalletError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)

  const isOneClickOrder = useMemo(
    () => order.swapLegs.some((l) => l.correlationId),
    [order.swapLegs],
  )

  const canSubmit = canSubmitDeposit(order.status)

  const requiredAmountBase = useMemo(() => {
    return order.swapLegs.reduce((sum, leg) => sum + BigInt(leg.amountIn), 0n)
  }, [order.swapLegs])

  const pollQuery = trpc.orders.pollStatus.queryOptions({ orderId: order.id })
  const submitMutation = useMutation({
    ...trpc.orders.submitDepositTx.mutationOptions(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: pollQuery.queryKey })
      setTxHash('')
    },
  })

  const canWalletDeposit =
    isOneClickOrder &&
    canSubmit &&
    Boolean(near.accountId) &&
    near.accountId === order.intentsAccountId &&
    !submitMutation.isPending &&
    !isSending &&
    !order.depositTxHash

  const plannedTransfers = useMemo(() => {
    return order.swapLegs.map((leg) => ({
      destinationAssetId: leg.destinationAssetId,
      depositAddress: leg.depositAddress,
      amountInFormatted: leg.amountInFormatted,
      status: leg.status,
    }))
  }, [order.swapLegs])

  useEffect(() => {
    if (!isOneClickOrder) return
    if (!canSubmit) return
    if (order.depositTxHash) return
    if (typeof window === 'undefined') return

    const params = new URLSearchParams(window.location.search)
    const hashes = params.get('transactionHashes')
    if (!hashes) return

    const returnedTxHash = hashes
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean)
      .at(-1)
    if (!returnedTxHash) return

    const key = `oneclick:depositSubmit:${order.id}:${returnedTxHash}`
    if (sessionStorage.getItem(key) === '1') return
    sessionStorage.setItem(key, '1')

    submitMutation.mutate({ orderId: order.id, txHash: returnedTxHash })

    params.delete('transactionHashes')
    params.delete('errorCode')
    params.delete('errorMessage')
    params.delete('signMeta')

    const qs = params.toString()
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${
      window.location.hash
    }`
    window.history.replaceState({}, '', nextUrl)
  }, [canSubmit, isOneClickOrder, order.depositTxHash, order.id, submitMutation])

  const buildMtTransferActions = useCallback(() => {
    return order.swapLegs.map((leg) =>
      functionCallAction(
        'mt_transfer',
        {
          token_id: order.quote.fundingTokenId,
          receiver_id: leg.depositAddress,
          amount: leg.amountIn,
        },
        30n * TGas,
        1n,
      ),
    )
  }, [order.quote.fundingTokenId, order.swapLegs])

  const buildAutoTopUpTransaction = useCallback(
    async (
      missingAmountBase: bigint,
    ): Promise<{ receiverId: string; actions: Array<ConnectorAction> }> => {
      const tokenId = order.quote.fundingTokenId
      if (!tokenId.startsWith(NEP141_PREFIX)) {
        throw new Error(`Auto top-up unsupported for funding token: ${tokenId}`)
      }

      const contractId = tokenId.slice(NEP141_PREFIX.length)

      const assetIds = tokenId === `nep141:${WRAP_NEAR_CONTRACT_ID}` ? ['near', tokenId] : [tokenId]

      const walletBalances = await queryClient.fetchQuery(
        trpc.wallet.getBalances.queryOptions({
          accountId: order.intentsAccountId,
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
                msg: order.intentsAccountId,
              },
              50n * TGas,
              1n,
            ),
          ],
        }
      }

      const nearBalance = BigInt(walletBalances.balances.near)
      const nearAvailable =
        nearBalance > NEAR_GAS_RESERVE_YOCTO ? nearBalance - NEAR_GAS_RESERVE_YOCTO : 0n

      const wrapNeeded = missingAmountBase > tokenBalance ? missingAmountBase - tokenBalance : 0n
      if (wrapNeeded > nearAvailable) {
        throw new Error('Insufficient NEAR to wrap and top up Intents')
      }

      const actions: Array<ConnectorAction> = []
      if (wrapNeeded > 0n) {
        actions.push(functionCallAction('near_deposit', {}, 10n * TGas, wrapNeeded))
      }
      actions.push(
        functionCallAction(
          'ft_transfer_call',
          {
            receiver_id: INTENTS_CONTRACT_ID,
            amount: missingAmountBase.toString(),
            msg: order.intentsAccountId,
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
    [order.intentsAccountId, order.quote.fundingTokenId, queryClient, trpc],
  )

  const sendDeposit = useCallback(async () => {
    if (!isOneClickOrder) return
    if (!near.accountId) {
      near.connect()
      return
    }

    if (near.accountId !== order.intentsAccountId) {
      setWalletError(`Connected wallet must be ${order.intentsAccountId}`)
      return
    }

    setWalletError(null)
    setIsSending(true)
    try {
      const intentsBalanceRes = await queryClient.fetchQuery(
        trpc.wallet.getIntentsTokenBalance.queryOptions({
          intentsAccountId: order.intentsAccountId,
          tokenId: order.quote.fundingTokenId,
        }),
      )

      const intentsBalance = BigInt(intentsBalanceRes.balance)
      const missingAmountBase =
        requiredAmountBase > intentsBalance ? requiredAmountBase - intentsBalance : 0n

      const mtTransferActions = buildMtTransferActions()

      if (missingAmountBase > 0n) {
        const topUpTx = await buildAutoTopUpTransaction(missingAmountBase)
        try {
          const outcomes = await near.signAndSendTransactions({
            transactions: [
              { receiverId: topUpTx.receiverId, actions: topUpTx.actions },
              { receiverId: INTENTS_CONTRACT_ID, actions: mtTransferActions },
            ],
          })

          const lastOutcome = (outcomes as any)?.[(outcomes as any)?.length - 1]
          const hash = lastOutcome?.transaction?.hash as string | undefined
          if (hash) submitMutation.mutate({ orderId: order.id, txHash: hash })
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
            actions: mtTransferActions,
          })

          const hash = (outcome as any)?.transaction?.hash as string | undefined
          if (hash) submitMutation.mutate({ orderId: order.id, txHash: hash })
        }
      } else {
        const outcome = await near.signAndSendTransaction({
          receiverId: INTENTS_CONTRACT_ID,
          actions: mtTransferActions,
        })

        const hash = (outcome as any)?.transaction?.hash as string | undefined
        if (hash) submitMutation.mutate({ orderId: order.id, txHash: hash })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setWalletError(msg)
    } finally {
      setIsSending(false)
    }
  }, [
    buildAutoTopUpTransaction,
    buildMtTransferActions,
    isOneClickOrder,
    near,
    order.id,
    order.intentsAccountId,
    order.quote.fundingTokenId,
    queryClient,
    requiredAmountBase,
    submitMutation,
    trpc.wallet.getIntentsTokenBalance,
  ])

  useEffect(() => {
    if (!canWalletDeposit) return
    if (typeof window === 'undefined') return

    const key = `basket:autoDeposit:${order.id}`
    if (sessionStorage.getItem(key) !== '1') return
    sessionStorage.removeItem(key)

    void sendDeposit()
  }, [canWalletDeposit, order.id, sendDeposit])

  return (
    <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
      <h2 className="text-lg font-bold">Deposit</h2>

      {isOneClickOrder ? (
        <div className="mt-3 space-y-2 text-sm">
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Via</span>
            <span className="truncate">NEAR Intents (mt_transfer)</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">From</span>
            <span className="truncate">{order.intentsAccountId}</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Token</span>
            <span className="truncate">{order.quote.fundingTokenId}</span>
          </div>
        </div>
      ) : (
        <div className="mt-3 text-sm opacity-80">
          Demo mode (no 1Click env configured).
        </div>
      )}

      <div className="mt-4 border border-black bg-amber-50 p-3 text-sm">
        <div className="font-bold">Planned transfers</div>
        <ul className="mt-2 space-y-1">
          {plannedTransfers.map((t) => (
            <li
              key={t.depositAddress}
              className="flex items-center justify-between gap-3"
            >
              <span className="truncate">{t.destinationAssetId}</span>
              <span className="shrink-0 tabular-nums opacity-80">
                {t.amountInFormatted}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {isOneClickOrder ? (
        <div className="mt-4 flex flex-col gap-2">
          {!near.accountId ? (
            <div className="text-xs opacity-70">
              Connect your wallet to submit the deposit transaction.
            </div>
          ) : near.accountId !== order.intentsAccountId ? (
            <div className="text-xs opacity-70">
              Connected as <span className="font-bold">{near.accountId}</span>.
              Switch to <span className="font-bold">{order.intentsAccountId}</span>.
            </div>
          ) : null}

          <button
            type="button"
            disabled={!canWalletDeposit}
            onClick={() => void sendDeposit()}
            className="border-2 border-black bg-amber-200 px-3 py-2 text-sm font-bold shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSending ? 'Sending…' : 'Send deposit'}
          </button>

          <div className="text-xs opacity-70">
            {order.quote.fundingTokenId === 'nep141:wrap.near'
              ? 'We’ll top up your Intents balance automatically (and wrap NEAR → wNEAR if needed).'
              : 'We’ll top up your Intents balance automatically if needed.'}
          </div>

          {walletError ? (
            <div className="border border-black bg-red-100 p-2 text-xs">
              {walletError}
            </div>
          ) : null}
        </div>
      ) : null}

      <details className="mt-4 border border-black bg-white p-3 text-sm">
        <summary className="cursor-pointer select-none font-bold">
          Troubleshooting
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          <div className="text-xs opacity-70">
            If your deposit looks stuck, you can manually submit the on-chain
            transaction hash to help processing.
          </div>

          {order.depositTxHash ? (
            <div className="border border-black bg-amber-50 p-2 text-xs">
              Deposit tx already submitted:{' '}
              <span className="break-all font-mono">{order.depositTxHash}</span>
            </div>
          ) : (
            <>
              <label className="text-sm font-bold" htmlFor="txHash">
                Deposit tx hash (optional submit)
              </label>
              <input
                id="txHash"
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="paste tx hash..."
                className="w-full border-2 border-black bg-amber-50 px-3 py-2 text-sm outline-none"
              />
              <button
                type="button"
                disabled={
                  !canSubmit || submitMutation.isPending || txHash.trim().length === 0
                }
                onClick={() =>
                  submitMutation.mutate({
                    orderId: order.id,
                    txHash: txHash.trim(),
                  })
                }
                className="border-2 border-black bg-black px-3 py-2 text-sm font-bold text-amber-50 shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Submit deposit tx
              </button>

              {submitMutation.error ? (
                <div className="border border-black bg-red-100 p-2 text-xs">
                  {(submitMutation.error as Error).message}
                </div>
              ) : null}
            </>
          )}
        </div>
      </details>
    </section>
  )
}
