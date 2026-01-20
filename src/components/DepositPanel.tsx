import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { Order, OrderStatus } from '@/domain/types'
import { decimalToBaseUnits } from '@/domain/units'
import { INTENTS_CONTRACT_ID, WRAP_NEAR_CONTRACT_ID } from '@/integrations/near/constants'
import { useNearWallet } from '@/integrations/near/wallet'
import { useTRPC } from '@/integrations/trpc/react'

const TGas = 1_000_000_000_000n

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
    Boolean(near.actionCreators) &&
    Boolean(near.accountId) &&
    near.accountId === order.intentsAccountId &&
    !submitMutation.isPending &&
    !isSending &&
    !order.depositTxHash

  const canTopUpNear =
    isOneClickOrder &&
    canSubmit &&
    Boolean(near.actionCreators) &&
    Boolean(near.accountId) &&
    near.accountId === order.intentsAccountId &&
    order.quote.fundingTokenId === 'nep141:wrap.near' &&
    !submitMutation.isPending &&
    !isSending

  const plannedTransfers = useMemo(() => {
    return order.swapLegs.map((leg) => ({
      destinationAssetId: leg.destinationAssetId,
      depositAddress: leg.depositAddress,
      amountInFormatted: leg.amountInFormatted,
      status: leg.status,
    }))
  }, [order.swapLegs])

  useEffect(() => {
    if (!canWalletDeposit) return
    if (typeof window === 'undefined') return

    const key = `basket:autoDeposit:${order.id}`
    if (sessionStorage.getItem(key) !== '1') return
    sessionStorage.removeItem(key)

    const send = async () => {
      if (!near.actionCreators || !near.accountId) return
      setWalletError(null)
      setIsSending(true)
      try {
        const actions = order.swapLegs.map((leg) =>
          near.actionCreators!.functionCall(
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

        const outcome = await near.signAndSendTransaction({
          receiverId: INTENTS_CONTRACT_ID,
          actions,
          callbackUrl: window.location.href,
        })

        const hash = (outcome as any)?.transaction?.hash as string | undefined
        if (hash) {
          submitMutation.mutate({ orderId: order.id, txHash: hash })
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setWalletError(msg)
      } finally {
        setIsSending(false)
      }
    }

    void send()
  }, [
    canWalletDeposit,
    near,
    order.id,
    order.quote.fundingTokenId,
    order.swapLegs,
    submitMutation,
  ])

  useEffect(() => {
    if (!isOneClickOrder) return
    if (!canSubmit) return
    if (order.depositTxHash) return
    if (typeof window === 'undefined') return

    const params = new URLSearchParams(window.location.search)
    const hashes = params.get('transactionHashes')
    if (!hashes) return

    const returnedTxHash = hashes.split(',')[0]?.trim()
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

  const sendDeposit = async () => {
    if (!isOneClickOrder) return
    if (!near.accountId) {
      near.connect()
      return
    }

    if (near.accountId !== order.intentsAccountId) {
      setWalletError(`Connected wallet must be ${order.intentsAccountId}`)
      return
    }

    if (!near.actionCreators) {
      setWalletError('Wallet not ready')
      return
    }

    setWalletError(null)
    setIsSending(true)
    try {
      const actions = order.swapLegs.map((leg) =>
        near.actionCreators!.functionCall(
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

      const callbackUrl =
        typeof window !== 'undefined' ? window.location.href : undefined

      const outcome = await near.signAndSendTransaction({
        receiverId: INTENTS_CONTRACT_ID,
        actions,
        callbackUrl,
      })

      const hash = (outcome as any)?.transaction?.hash as string | undefined
      if (hash) {
        submitMutation.mutate({ orderId: order.id, txHash: hash })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setWalletError(msg)
    } finally {
      setIsSending(false)
    }
  }

  const topUpNear = async () => {
    if (!isOneClickOrder) return
    if (!near.accountId) {
      near.connect()
      return
    }
    if (near.accountId !== order.intentsAccountId) {
      setWalletError(`Connected wallet must be ${order.intentsAccountId}`)
      return
    }
    if (!near.actionCreators) {
      setWalletError('Wallet not ready')
      return
    }

    setWalletError(null)
    setIsSending(true)
    try {
      const amount = decimalToBaseUnits(order.quote.spendAmount, 24)
      const actions = [
        near.actionCreators.functionCall('near_deposit', {}, 10n * TGas, amount),
        near.actionCreators.functionCall(
          'ft_transfer_call',
          {
            receiver_id: INTENTS_CONTRACT_ID,
            amount: amount.toString(),
            msg: order.intentsAccountId,
          },
          50n * TGas,
          1n,
        ),
      ]

      const callbackUrl =
        typeof window !== 'undefined' ? window.location.href : undefined

      await near.signAndSendTransaction({
        receiverId: WRAP_NEAR_CONTRACT_ID,
        actions,
        callbackUrl,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setWalletError(msg)
    } finally {
      setIsSending(false)
    }
  }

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

          {order.quote.fundingTokenId === 'nep141:wrap.near' ? (
            <button
              type="button"
              disabled={!canTopUpNear}
              onClick={() => void topUpNear()}
              className="border-2 border-black bg-white px-3 py-2 text-sm font-bold shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Deposit NEAR → Intents (wNEAR)
            </button>
          ) : null}

          {walletError ? (
            <div className="border border-black bg-red-100 p-2 text-xs">
              {walletError}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex flex-col gap-2">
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
          disabled={!canSubmit || submitMutation.isPending || txHash.trim().length === 0}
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
      </div>
    </section>
  )
}
