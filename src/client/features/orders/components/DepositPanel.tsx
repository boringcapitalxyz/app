import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import type { ConnectorAction } from '@hot-labs/near-connect'
import type { Order, OrderStatus } from '@/shared/domain/types'
import {
  INTENTS_CONTRACT_ID,
  WRAP_NEAR_CONTRACT_ID,
} from '@/shared/near/constants'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useNearWallet } from '@/client/integrations/near/wallet'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import {
  evmAddressToIntentsAccountId,
  solanaAddressToHex,
} from '@/client/integrations/wallet/shared/addressConversion'
import { useTRPC } from '@/client/integrations/trpc/react'
import { Address } from '@/client/ui/components/Address'
import { Identifier } from '@/client/ui/components/Identifier'
import { TokenAmount } from '@/client/ui/components/TokenAmount'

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
  const account = useAccount()
  const auth = useAppAuth()
  const near = useNearWallet()
  const wallet = useWallet()

  const [txHash, setTxHash] = useState('')
  const [walletError, setWalletError] = useState<ReactNode | null>(null)
  const [isSending, setIsSending] = useState(false)

  const isOneClickOrder = useMemo(
    () => order.swapLegs.some((l) => l.correlationId),
    [order.swapLegs],
  )

  const depositType = useMemo(
    () => order.swapLegs[0]?.depositType ?? 'INTENTS',
    [order.swapLegs],
  )

  const canSubmit = canSubmitDeposit(order.status)
  const submitBlockedReason = useMemo(() => {
    if (!account.canMutate) {
      return 'Read-only view mode is active. Close view mode to submit deposits.'
    }
    if (auth.isLoading) return 'Checking verification…'
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to submit deposits.'
    }
    if (!canSubmit) {
      return 'Deposit submission is unavailable for this order status.'
    }
    return null
  }, [account.canMutate, auth.isLoading, auth.isLoggedIn, canSubmit])

  const fundingTokenLabel =
    order.quote.fundingToken?.symbol ?? order.quote.fundingTokenId
  const fundingTokenIcon = order.quote.fundingToken?.icon
  const fundingTransferAssetId =
    order.quote.fundingTokenTransferAssetId ?? order.quote.fundingTokenId

  const requiredAmountBase = useMemo(() => {
    return order.swapLegs.reduce((sum, leg) => sum + BigInt(leg.amountIn), 0n)
  }, [order.swapLegs])

  const pollQuery = trpc.orders.pollStatus.queryOptions({ orderId: order.id })
  const submitMutation = useMutation({
    ...trpc.orders.submitDepositTx.mutationOptions(),
    onSuccess: (next) => {
      queryClient.setQueryData(pollQuery.queryKey, next)
      queryClient.invalidateQueries({ queryKey: pollQuery.queryKey })
      setTxHash('')
    },
  })
  const submitDepositTx = useCallback(
    (txHashValue: string): boolean => {
      if (submitBlockedReason) {
        setWalletError(submitBlockedReason)
        return false
      }

      submitMutation.mutate({ orderId: order.id, txHash: txHashValue })
      return true
    },
    [order.id, submitBlockedReason, submitMutation],
  )

  const connectedIntentsAccountId = useMemo(() => {
    const chainType = wallet.state.chainType
    const address = wallet.state.address
    if (!chainType || !address) return null

    if (chainType === 'near') return address
    if (chainType === 'evm') return evmAddressToIntentsAccountId(address)
    if (chainType === 'solana') return solanaAddressToHex(address)

    return null
  }, [wallet.state.address, wallet.state.chainType])

  const isCorrectWalletForOrder =
    Boolean(connectedIntentsAccountId) &&
    connectedIntentsAccountId === order.intentsAccountId

  const [originDepositSent, setOriginDepositSent] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (depositType !== 'ORIGIN_CHAIN') {
      setOriginDepositSent(false)
      return
    }
    const key = `bucket:originDepositSent:${order.id}`
    const legacyKey = `bucket:originDepositSent:${order.id}`
    const stored =
      sessionStorage.getItem(key) ?? sessionStorage.getItem(legacyKey)
    if (stored && sessionStorage.getItem(key) !== stored) {
      sessionStorage.setItem(key, stored)
      sessionStorage.removeItem(legacyKey)
    }
    setOriginDepositSent(stored === '1')
  }, [depositType, order.id])

  const canWalletDeposit =
    account.canMutate &&
    isOneClickOrder &&
    canSubmit &&
    !submitBlockedReason &&
    !submitMutation.isPending &&
    !isSending &&
    (depositType === 'INTENTS'
      ? Boolean(near.accountId) &&
        near.accountId === order.intentsAccountId &&
        !order.depositTxHash
      : wallet.isReady &&
        Boolean(wallet.state.address) &&
        Boolean(wallet.state.chainType) &&
        isCorrectWalletForOrder &&
        !originDepositSent)

  const plannedTransfers = useMemo(() => {
    const tokenByAssetId = new Map(
      order.quote.legs.map((leg) => [leg.assetId, leg.token] as const),
    )

    return order.swapLegs.map((leg) => {
      const token = tokenByAssetId.get(leg.destinationAssetId)
      return {
        destinationAssetId: leg.destinationAssetId,
        destinationLabel: token?.symbol ?? leg.destinationAssetId,
        destinationIcon: token?.icon,
        depositAddress: leg.depositAddress,
        depositMemo: leg.depositMemo,
        amountInFormatted: leg.amountInFormatted,
        status: leg.status,
      }
    })
  }, [order.quote.legs, order.swapLegs])

  useEffect(() => {
    if (!account.canMutate) return
    if (!isOneClickOrder) return
    if (depositType !== 'INTENTS') return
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

    if (!submitDepositTx(returnedTxHash)) return
    sessionStorage.setItem(key, '1')

    params.delete('transactionHashes')
    params.delete('errorCode')
    params.delete('errorMessage')
    params.delete('signMeta')

    const qs = params.toString()
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${
      window.location.hash
    }`
    window.history.replaceState({}, '', nextUrl)
  }, [
    account.canMutate,
    canSubmit,
    isOneClickOrder,
    order.depositTxHash,
    order.id,
    submitDepositTx,
  ])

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

      const assetIds =
        tokenId === `nep141:${WRAP_NEAR_CONTRACT_ID}`
          ? ['near', tokenId]
          : [tokenId]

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
    setWalletError(null)
    setIsSending(true)
    try {
      if (!account.canMutate) {
        throw new Error(
          'Read-only view mode is active. Close view mode to submit deposits.',
        )
      }
      if (submitBlockedReason) {
        setWalletError(submitBlockedReason)
        return
      }

      if (depositType === 'ORIGIN_CHAIN') {
        if (!wallet.isReady) {
          throw new Error('Wallet provider not ready')
        }
        if (!wallet.state.address || !wallet.state.chainType) {
          throw new Error('Connect your wallet to submit the deposit.')
        }
        if (!isCorrectWalletForOrder) {
          setWalletError(
            <>
              Connected wallet must match{' '}
              <Address address={order.intentsAccountId} className="font-bold" />
              .
            </>,
          )
          return
        }

        for (const leg of order.swapLegs) {
          await wallet.sendTransfer({
            assetId: fundingTransferAssetId,
            to: leg.depositAddress,
            amount: leg.amountIn,
            memo: leg.depositMemo,
          })
        }

        if (typeof window !== 'undefined') {
          const key = `bucket:originDepositSent:${order.id}`
          sessionStorage.setItem(key, '1')
          sessionStorage.removeItem(`bucket:originDepositSent:${order.id}`)
        }
        setOriginDepositSent(true)
        return
      }

      if (!near.accountId) {
        near.connect()
        return
      }

      if (near.accountId !== order.intentsAccountId) {
        setWalletError(
          <>
            Connected wallet must be{' '}
            <Address address={order.intentsAccountId} className="font-bold" />.
          </>,
        )
        return
      }

      const intentsBalanceRes = await queryClient.fetchQuery(
        trpc.wallet.getIntentsTokenBalance.queryOptions({
          intentsAccountId: order.intentsAccountId,
          tokenId: order.quote.fundingTokenId,
        }),
      )

      const intentsBalance = BigInt(intentsBalanceRes.balance)
      const missingAmountBase =
        requiredAmountBase > intentsBalance
          ? requiredAmountBase - intentsBalance
          : 0n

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
          if (hash && !submitDepositTx(hash)) {
            setWalletError(
              'Deposit was sent on-chain, but tx hash submission is blocked. Verify your wallet and submit the hash in Troubleshooting.',
            )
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
            actions: mtTransferActions,
          })

          const hash = (outcome as any)?.transaction?.hash as string | undefined
          if (hash && !submitDepositTx(hash)) {
            setWalletError(
              'Deposit was sent on-chain, but tx hash submission is blocked. Verify your wallet and submit the hash in Troubleshooting.',
            )
          }
        }
      } else {
        const outcome = await near.signAndSendTransaction({
          receiverId: INTENTS_CONTRACT_ID,
          actions: mtTransferActions,
        })

        const hash = (outcome as any)?.transaction?.hash as string | undefined
        if (hash && !submitDepositTx(hash)) {
          setWalletError(
            'Deposit was sent on-chain, but tx hash submission is blocked. Verify your wallet and submit the hash in Troubleshooting.',
          )
        }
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
    account.canMutate,
    depositType,
    isOneClickOrder,
    isCorrectWalletForOrder,
    near,
    order.id,
    order.intentsAccountId,
    order.quote.fundingTokenId,
    order.swapLegs,
    queryClient,
    requiredAmountBase,
    setOriginDepositSent,
    submitBlockedReason,
    submitDepositTx,
    trpc.wallet.getIntentsTokenBalance,
    wallet,
  ])

  useEffect(() => {
    if (!account.canMutate) return
    if (!canWalletDeposit) return
    if (typeof window === 'undefined') return

    const key = `bucket:autoDeposit:${order.id}`
    const legacyKey = `bucket:autoDeposit:${order.id}`
    const stored =
      sessionStorage.getItem(key) ?? sessionStorage.getItem(legacyKey)
    if (stored !== '1') return
    sessionStorage.removeItem(key)
    sessionStorage.removeItem(legacyKey)

    void sendDeposit()
  }, [account.canMutate, canWalletDeposit, order.id, sendDeposit])

  return (
    <section className="t-panel">
      <h2 className="t-panel-title">DEPOSIT</h2>

      {isOneClickOrder ? (
        <div className="mt-3 space-y-2 text-t10">
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Via</span>
            <span className="truncate">
              {depositType === 'INTENTS'
                ? 'NEAR Intents (mt_transfer)'
                : 'Origin chain (deposit address)'}
            </span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">
              {depositType === 'INTENTS' ? 'Intents account' : 'Recipient'}
            </span>
            <span>
              <Address address={order.intentsAccountId} copyable />
            </span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Token</span>
            <span className="flex items-center gap-2 truncate">
              {fundingTokenIcon ? (
                <img
                  src={fundingTokenIcon}
                  alt=""
                  className="h-4 w-4 rounded-full"
                />
              ) : null}
              <span className="truncate">{fundingTokenLabel}</span>
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-3 text-t10 text-muted">
          Demo mode (no 1Click env configured).
        </div>
      )}

      <div className="mt-4 border border-ink p-2 text-t10">
        <div className="font-bold">Planned transfers</div>
        <ul className="mt-2 space-y-1">
          {plannedTransfers.map((t) => (
            <li key={t.depositAddress} className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 truncate">
                  {t.destinationIcon ? (
                    <img
                      src={t.destinationIcon}
                      alt=""
                      className="h-4 w-4 rounded-full"
                    />
                  ) : null}
                  <span className="truncate">{t.destinationLabel}</span>
                </span>
                <span className="shrink-0 tabular-nums opacity-80">
                  <TokenAmount value={t.amountInFormatted} />
                </span>
              </div>

              {isOneClickOrder && depositType === 'ORIGIN_CHAIN' ? (
                <div className="space-y-1 text-t9 text-muted">
                  <div className="break-all font-mono">
                    <Address address={t.depositAddress} copyable />
                  </div>
                  {t.depositMemo ? (
                    <div className="break-all">
                      Memo: <span className="font-mono">{t.depositMemo}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      {isOneClickOrder ? (
        <div className="mt-4 flex flex-col gap-2">
          {!account.canMutate ? (
            <div className="text-t9 text-muted">
              Read-only view mode is active. Close view mode to submit deposits.
            </div>
          ) : depositType === 'INTENTS' ? (
            !near.accountId ? (
              <div className="text-t9 text-muted">
                Connect your NEAR wallet to submit the deposit transaction.
              </div>
            ) : near.accountId !== order.intentsAccountId ? (
              <div className="text-t9 text-muted">
                Connected as{' '}
                <Address address={near.accountId} className="font-bold" />.
                Switch to{' '}
                <Address
                  address={order.intentsAccountId}
                  className="font-bold"
                />
                .
              </div>
            ) : null
          ) : !wallet.state.address ? (
            <div className="text-t9 text-muted">
              Connect your wallet to submit the deposits.
            </div>
          ) : !isCorrectWalletForOrder ? (
            <div className="text-t9 text-muted">
              Connected as{' '}
              <Address
                address={wallet.state.displayAddress ?? wallet.state.address}
                className="font-bold"
              />
              . Switch to the wallet used to create this order.
            </div>
          ) : null}

          <button
            type="button"
            disabled={!canWalletDeposit}
            onClick={() => void sendDeposit()}
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSending ? 'Sending…' : 'Send deposit'}
          </button>

          {depositType === 'INTENTS' ? (
            <div className="text-t9 text-muted">
              {order.quote.fundingTokenId === 'nep141:wrap.near'
                ? 'We’ll top up your Intents balance automatically (and wrap NEAR → wNEAR if needed).'
                : 'We’ll top up your Intents balance automatically if needed.'}
            </div>
          ) : (
            <div className="text-t9 text-muted">
              You’ll be prompted to sign one transaction per bucket leg on your
              origin chain.
            </div>
          )}

          {walletError ? (
            <div className="border border-ink p-2 text-t9 text-red-700">
              {walletError}
            </div>
          ) : null}
        </div>
      ) : null}

      <details className="mt-4 border border-ink bg-paper p-2 text-t10">
        <summary className="cursor-pointer select-none font-bold">
          Troubleshooting
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          {depositType === 'INTENTS' ? (
            <div className="text-t9 text-muted">
              If your deposit looks stuck, you can manually submit the on-chain
              transaction hash to help processing.
            </div>
          ) : (
            <div className="text-t9 text-muted">
              Origin-chain deposits are tracked via the deposit addresses above.
              Manual tx hash submission is not supported yet.
            </div>
          )}

          {depositType === 'ORIGIN_CHAIN' ? null : order.depositTxHash ? (
            <div className="border border-ink p-2 text-t9">
              Deposit tx already submitted:{' '}
              <Identifier value={order.depositTxHash} />
            </div>
          ) : (
            <>
              <label className="text-t10 font-bold" htmlFor="txHash">
                Deposit tx hash (optional submit)
              </label>
              <input
                id="txHash"
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="paste tx hash..."
                className="t-input w-full"
              />
              <button
                type="button"
                disabled={
                  Boolean(submitBlockedReason) ||
                  submitMutation.isPending ||
                  txHash.trim().length === 0
                }
                onClick={() => {
                  const trimmed = txHash.trim()
                  if (!trimmed) return
                  submitDepositTx(trimmed)
                }}
                className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                Submit deposit tx
              </button>

              {submitBlockedReason ? (
                <div className="border border-ink p-2 text-t9 text-muted">
                  {submitBlockedReason}
                </div>
              ) : null}

              {submitMutation.error ? (
                <div className="border border-ink p-2 text-t9 text-red-700">
                  {submitMutation.error.message}
                </div>
              ) : null}
            </>
          )}
        </div>
      </details>
    </section>
  )
}
