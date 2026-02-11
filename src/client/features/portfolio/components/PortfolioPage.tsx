import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { base64 } from '@scure/base'

import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { ExitInvestmentDialog } from './ExitInvestmentDialog'
import { IntentsBalancesSection } from './IntentsBalancesSection'
import { PnLDashboard } from './PnLDashboard'
import type { ExitSymbolOption, ExitToSymbol } from './ExitInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'

function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase()
}

function pickExitToTokenId(args: {
  tokens: Array<DepositToken>
  exitToSymbol: ExitToSymbol
  preferredBlockchain: string | null
}): string | null {
  const matches = args.tokens.filter(
    (t) => normalizeSymbol(t.symbol) === args.exitToSymbol,
  )
  if (matches.length === 0) return null

  if (args.preferredBlockchain) {
    const sameChain = matches.find(
      (t) => t.blockchain === args.preferredBlockchain,
    )
    if (sameChain) return sameChain.id
  }

  const near = matches.find((t) => t.blockchain === 'near')
  if (near) return near.id

  return matches[0]?.id ?? null
}

export function PortfolioPage() {
  const trpc = useTRPC()
  const wallet = useWallet()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [exitInvestment, setExitInvestment] = useState<InvestmentRow | null>(
    null,
  )
  const [exitErrorMessage, setExitErrorMessage] = useState<string | null>(null)
  const [exportErrorMessage, setExportErrorMessage] = useState<string | null>(
    null,
  )

  const exitDetailsQuery = useQuery({
    ...trpc.portfolio.getInvestmentPerformance.queryOptions({
      orderId: exitInvestment?.orderId ?? 'missing',
    }),
    enabled: Boolean(exitInvestment?.orderId),
  })

  const exitOrder = exitDetailsQuery.data?.order ?? null

  const exitRequirements = useMemo(() => {
    const requiredByTokenId = new Map<string, bigint>()
    const labelByTokenId = new Map<string, string>()
    let hasMissingAmounts = false

    if (exitOrder) {
      for (const leg of exitOrder.quote.legs) {
        labelByTokenId.set(leg.assetId, leg.token?.symbol ?? leg.assetId)

        const raw = leg.estimatedOutAmount
        if (!raw) {
          hasMissingAmounts = true
          continue
        }

        let amountBase = 0n
        try {
          amountBase = BigInt(raw)
        } catch {
          hasMissingAmounts = true
          continue
        }

        if (amountBase <= 0n) continue
        requiredByTokenId.set(
          leg.assetId,
          (requiredByTokenId.get(leg.assetId) ?? 0n) + amountBase,
        )
      }
    }

    return {
      requiredByTokenId,
      labelByTokenId,
      hasMissingAmounts,
    }
  }, [exitOrder])

  const intents = useIntentsBalances({ tokenSource: 'owned' })

  const exitRequiredTokenIds = useMemo(() => {
    const out = Array.from(exitRequirements.requiredByTokenId.keys()).filter(
      Boolean,
    )
    out.sort((a, b) => a.localeCompare(b))
    return out
  }, [exitRequirements.requiredByTokenId])

  const exitRequiredTokenIdChunks = useMemo(() => {
    const out: Array<Array<string>> = []
    for (let i = 0; i < exitRequiredTokenIds.length; i += 50) {
      out.push(exitRequiredTokenIds.slice(i, i + 50))
    }
    return out
  }, [exitRequiredTokenIds])

  const exitRequiredBalancesQueries = useQueries({
    queries: exitRequiredTokenIdChunks.map((chunk) => ({
      ...trpc.wallet.getIntentsTokenBalances.queryOptions({
        intentsAccountId: intents.intentsAccountId ?? 'missing',
        tokenIds: chunk.length > 0 ? chunk : ['missing'],
      }),
      enabled:
        Boolean(exitInvestment?.orderId) &&
        Boolean(intents.intentsAccountId) &&
        chunk.length > 0,
    })),
  })

  const exitRequiredBalancesByTokenId = useMemo(() => {
    const out: Record<string, string> = {}
    for (const q of exitRequiredBalancesQueries) {
      const balances = q.data?.balances
      if (!balances) continue
      Object.assign(out, balances)
    }
    return out
  }, [exitRequiredBalancesQueries])

  const exitRequiredBalancesErrorMessage = useMemo(() => {
    const queryError = exitRequiredBalancesQueries.find((q) => q.isError)?.error
    if (queryError) {
      return queryError instanceof Error
        ? queryError.message
        : String(queryError)
    }

    for (const q of exitRequiredBalancesQueries) {
      const dataError = q.data?.errors[0]
      if (!dataError) continue
      return dataError.message
    }

    return null
  }, [exitRequiredBalancesQueries])

  const isLoadingExitRequiredBalances =
    exitRequiredTokenIds.length > 0 &&
    exitRequiredBalancesQueries.some((q) => q.isLoading)

  const exitMutation = useMutation({
    ...trpc.orders.exitInvestment.mutationOptions(),
  })

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const isExiting = exitMutation.isPending || publishMutation.isPending

  const exportMutation = useMutation({
    ...trpc.portfolio.exportHistoryCsv.mutationOptions(),
  })
  const isExporting = exportMutation.isPending

  const lastExitOrderIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // useMutation() results are not referentially stable, so avoid an effect that
    // runs every render and repeatedly calls reset(). Only reset when the
    // selected investment changes.
    const orderId = exitInvestment?.orderId ?? null
    if (orderId === lastExitOrderIdRef.current) return
    lastExitOrderIdRef.current = orderId

    setExitErrorMessage(null)
    exitMutation.reset()
    publishMutation.reset()
  }, [exitInvestment?.orderId, exitMutation, publishMutation])

  const exitSymbolOptions = useMemo(() => {
    const bySymbol = new Map<string, { icon?: string }>()
    for (const token of intents.tokens) {
      const symbol = token.symbol.trim().toUpperCase()
      if (symbol !== 'USDC' && symbol !== 'USDT') continue

      const icon = token.icon?.trim() || undefined
      const prev = bySymbol.get(symbol)
      if (!prev) {
        bySymbol.set(symbol, { icon })
        continue
      }
      if (!prev.icon && icon) prev.icon = icon
    }

    const out: Array<ExitSymbolOption> = []
    for (const [symbol, meta] of bySymbol.entries()) {
      if (symbol !== 'USDC' && symbol !== 'USDT') continue
      out.push({ symbol, icon: meta.icon })
    }

    out.sort((a, b) => {
      if (a.symbol === b.symbol) return 0
      if (a.symbol === 'USDC') return -1
      if (b.symbol === 'USDC') return 1
      return a.symbol.localeCompare(b.symbol)
    })

    return out
  }, [intents.tokens])

  const exitConfirmDisabledReason = useMemo(() => {
    if (!exitInvestment) return null

    if (!wallet.state.address || !wallet.state.chainType) {
      return 'Connect your wallet to exit this position.'
    }

    const supported =
      wallet.state.chainType === 'near' ||
      wallet.state.chainType === 'evm' ||
      wallet.state.chainType === 'solana' ||
      wallet.state.chainType === 'webauthn'
    if (!supported) {
      return 'Exiting is supported only for NEAR/EVM/Solana/Passkey wallets.'
    }

    if (!intents.intentsAccountId) {
      return 'Unable to derive Intents account ID for the connected wallet.'
    }

    if (exitDetailsQuery.isLoading) return 'Loading investment details…'
    if (exitDetailsQuery.error) return exitDetailsQuery.error.message

    if (!exitOrder) return 'Investment not found.'
    if (exitOrder.status !== 'SUCCESS') {
      return 'Only successful investments can be exited.'
    }

    if (exitRequirements.hasMissingAmounts) {
      return 'Exit is not available for this investment (missing executed token amounts).'
    }

    if (exitRequirements.requiredByTokenId.size === 0) {
      return 'Exit is not available for this investment (no non-zero legs).'
    }

    if (intents.isLoading) return 'Loading Intents balances…'
    if (intents.errorMessage) return intents.errorMessage
    if (isLoadingExitRequiredBalances) return 'Loading exit balance checks…'
    if (exitRequiredBalancesErrorMessage)
      return exitRequiredBalancesErrorMessage

    for (const [tokenId, requiredBase] of exitRequirements.requiredByTokenId) {
      const raw = Object.hasOwn(exitRequiredBalancesByTokenId, tokenId)
        ? exitRequiredBalancesByTokenId[tokenId]
        : Object.hasOwn(intents.balancesByTokenId, tokenId)
          ? intents.balancesByTokenId[tokenId]
          : '0'
      let availableBase = 0n
      try {
        availableBase = BigInt(raw)
      } catch {
        availableBase = 0n
      }

      if (availableBase < requiredBase) {
        const label = exitRequirements.labelByTokenId.get(tokenId) ?? tokenId
        return `Insufficient ${label} balance in Intents to exit this position.`
      }
    }

    return null
  }, [
    exitDetailsQuery.error,
    exitDetailsQuery.isLoading,
    exitInvestment,
    exitOrder,
    exitRequirements.hasMissingAmounts,
    exitRequirements.labelByTokenId,
    exitRequirements.requiredByTokenId,
    exitRequiredBalancesByTokenId,
    exitRequiredBalancesErrorMessage,
    isLoadingExitRequiredBalances,
    intents.balancesByTokenId,
    intents.errorMessage,
    intents.intentsAccountId,
    intents.isLoading,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const onCloseExitDialog = useCallback(() => {
    if (isExiting) return
    setExitInvestment(null)
    setExitErrorMessage(null)
  }, [isExiting])

  const onConfirmExit = useCallback(
    async (args: { investment: InvestmentRow; exitToSymbol: ExitToSymbol }) => {
      if (isExiting) return
      setExitErrorMessage(null)

      const userAddress = wallet.state.address
      const walletChain = wallet.state.chainType
      if (!userAddress || !walletChain) {
        setExitErrorMessage('Connect your wallet to exit.')
        return
      }

      if (
        walletChain !== 'near' &&
        walletChain !== 'evm' &&
        walletChain !== 'solana' &&
        walletChain !== 'webauthn'
      ) {
        setExitErrorMessage(
          'Exiting is supported only for NEAR/EVM/Solana/Passkey wallets.',
        )
        return
      }

      try {
        const details =
          exitDetailsQuery.data ??
          (await exitDetailsQuery.refetch().then((r) => r.data))

        const order = details?.order ?? null
        if (!order) {
          throw new Error('Unable to load investment details.')
        }

        const preferredBlockchain =
          intents.tokens.find((t) => t.id === order.quote.fundingTokenId)
            ?.blockchain ?? null

        const exitToTokenId = pickExitToTokenId({
          tokens: intents.tokens,
          exitToSymbol: args.exitToSymbol,
          preferredBlockchain,
        })

        if (!exitToTokenId) {
          throw new Error(`No ${args.exitToSymbol} token available for exit.`)
        }

        const exitResult = await exitMutation.mutateAsync({
          orderId: args.investment.orderId,
          exitToTokenId,
          slippageBps: 50,
          userAddress,
          userChainType: walletChain,
        })

        const pollStatusQuery = trpc.orders.pollStatus.queryOptions({
          orderId: exitResult.order.id,
        })
        queryClient.setQueryData(pollStatusQuery.queryKey, exitResult.order)

        const signedMessages: Array<
          | { messageType: 'ERC191'; message: string; signature: string }
          | { messageType: 'SOLANA'; message: string; signature: string }
          | {
              messageType: 'NEP413'
              message: string
              recipient: string
              nonce: string
              publicKey: string
              signature: string
            }
          | {
              messageType: 'WEBAUTHN'
              payload: string
              signature: {
                signature: string
                clientDataJSON: string
                authenticatorData: string
              }
            }
        > = []

        for (const req of exitResult.signingRequests) {
          switch (req.messageType) {
            case 'ERC191': {
              const res = await wallet.signMessage({
                chainType: 'evm',
                message: req.message,
              })
              if (res.chainType !== 'evm') {
                throw new Error('EVM wallet signing failed.')
              }
              signedMessages.push({
                messageType: 'ERC191' as const,
                message: req.message,
                signature: res.signature,
              })
              break
            }

            case 'NEP413': {
              if (!req.recipient || !req.nonce) {
                throw new Error('Invalid NEP413 signing request.')
              }

              const nonceBytes = base64.decode(req.nonce)
              const res = await wallet.signMessage({
                chainType: 'near',
                message: req.message,
                recipient: req.recipient,
                nonce: nonceBytes,
              })
              if (res.chainType !== 'near') {
                throw new Error('NEAR wallet signing failed.')
              }

              signedMessages.push({
                messageType: 'NEP413' as const,
                message: req.message,
                recipient: req.recipient,
                nonce: req.nonce,
                publicKey: res.publicKey,
                signature: res.signature,
              })
              break
            }

            case 'SOLANA': {
              const messageBytes = base64.decode(req.message)
              const res = await wallet.signMessage({
                chainType: 'solana',
                message: messageBytes,
              })
              if (res.chainType !== 'solana') {
                throw new Error('Solana wallet signing failed.')
              }
              signedMessages.push({
                messageType: 'SOLANA' as const,
                message: req.message,
                signature: base64.encode(res.signature),
              })
              break
            }

            case 'WEBAUTHN': {
              if (!req.challenge || !req.payload) {
                throw new Error('Invalid WebAuthn signing request.')
              }

              const challengeBytes = base64.decode(req.challenge)
              const res = await wallet.signMessage({
                chainType: 'webauthn',
                challenge: challengeBytes,
              })
              if (res.chainType !== 'webauthn') {
                throw new Error('Passkey signing failed.')
              }

              signedMessages.push({
                messageType: 'WEBAUTHN' as const,
                payload: req.payload,
                signature: {
                  signature: base64.encode(res.signature.signature),
                  clientDataJSON: base64.encode(res.signature.clientDataJSON),
                  authenticatorData: base64.encode(
                    res.signature.authenticatorData,
                  ),
                },
              })
              break
            }
          }
        }

        await publishMutation.mutateAsync({
          user: { userAddress, userChainType: walletChain },
          signedMessages,
          quoteHashes: [],
        })

        void queryClient.invalidateQueries({
          queryKey: pollStatusQuery.queryKey,
        })
        void queryClient.prefetchQuery(pollStatusQuery).catch(() => undefined)

        setExitInvestment(null)
        navigate({ to: '/orders/$id', params: { id: exitResult.order.id } })
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setExitErrorMessage(msg)
      }
    },
    [
      exitDetailsQuery,
      exitMutation,
      intents.tokens,
      isExiting,
      navigate,
      publishMutation,
      queryClient,
      trpc,
      wallet,
    ],
  )

  const benchmarksQuery = useQuery(trpc.portfolio.getBenchmarks.queryOptions())
  const investmentsQuery = useQuery({
    ...trpc.portfolio.listInvestments.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
      limit: 25,
    }),
    enabled: Boolean(intents.intentsAccountId),
  })

  const snapshotQuery = useQuery({
    ...trpc.portfolio.getSnapshot.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
    }),
    enabled: Boolean(intents.intentsAccountId),
  })

  const isLoading =
    benchmarksQuery.isLoading ||
    investmentsQuery.isLoading ||
    snapshotQuery.isLoading
  const error =
    benchmarksQuery.error || investmentsQuery.error || snapshotQuery.error

  const onExportHistoryCsv = useCallback(async () => {
    if (!intents.intentsAccountId) return
    if (isExporting) return

    setExportErrorMessage(null)

    try {
      const res = await exportMutation.mutateAsync({
        intentsAccountId: intents.intentsAccountId,
        limit: 10_000,
      })

      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setExportErrorMessage(msg)
    }
  }, [exportMutation, intents.intentsAccountId, isExporting])

  return (
    <main className="mt-4 space-y-6">
      <IntentsBalancesSection intents={intents} />

      {exportErrorMessage ? (
        <div className="t-panel text-red-700">{exportErrorMessage}</div>
      ) : null}

      {isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : error ? (
        <div className="t-panel text-red-700">{error.message}</div>
      ) : benchmarksQuery.data ? (
        <PnLDashboard
          benchmarks={benchmarksQuery.data}
          investments={investmentsQuery.data ?? []}
          holdings={snapshotQuery.data?.holdings ?? []}
          pnlSummary={snapshotQuery.data?.pnl ?? null}
          intentsAccountId={intents.intentsAccountId}
          onExportHistoryCsv={onExportHistoryCsv}
          isExporting={isExporting}
          onExitInvestment={(investment) => {
            setExitInvestment(investment)
          }}
        />
      ) : (
        <div className="text-t10">No data</div>
      )}

      <ExitInvestmentDialog
        investment={exitInvestment}
        onClose={onCloseExitDialog}
        onConfirm={onConfirmExit}
        symbolOptions={exitSymbolOptions}
        isSubmitting={isExiting}
        errorMessage={exitErrorMessage}
        confirmDisabledReason={exitConfirmDisabledReason}
      />
    </main>
  )
}
