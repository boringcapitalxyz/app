import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { base64 } from '@scure/base'

import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { ExitInvestmentDialog } from './ExitInvestmentDialog'
import { PnLDashboard } from './PnLDashboard'
import type { ExitSymbolOption, ExitToSymbol } from './ExitInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { formatBaseUnits } from '@/shared/domain/units'

function trimFractionDigits(raw: string, maxFractionDigits: number): string {
  const [whole, frac] = raw.split('.')
  if (!frac) return raw
  const trimmed = frac.slice(0, Math.max(0, maxFractionDigits))
  return trimmed.length ? `${whole}.${trimmed}` : whole
}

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

  const [exitInvestment, setExitInvestment] = useState<InvestmentRow | null>(
    null,
  )
  const [exitErrorMessage, setExitErrorMessage] = useState<string | null>(null)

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
      additionalTokenIds: Array.from(requiredByTokenId.keys()),
    }
  }, [exitOrder])

  const intents = useIntentsBalances({
    additionalTokenIds: exitRequirements.additionalTokenIds,
  })

  const exitMutation = useMutation({
    ...trpc.orders.exitInvestment.mutationOptions(),
  })

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const isExiting = exitMutation.isPending || publishMutation.isPending

  useEffect(() => {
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

    for (const [tokenId, requiredBase] of exitRequirements.requiredByTokenId) {
      const raw = intents.balancesByTokenId[tokenId] ?? '0'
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

  const isLoading = benchmarksQuery.isLoading || investmentsQuery.isLoading
  const error = benchmarksQuery.error || investmentsQuery.error

  const hasActiveWallet = Boolean(
    wallet.state.address && wallet.state.chainType,
  )
  const isSupportedActiveWallet =
    wallet.state.chainType === 'near' ||
    wallet.state.chainType === 'evm' ||
    wallet.state.chainType === 'solana' ||
    wallet.state.chainType === 'webauthn'

  const tokenRows = intents.tokens.map((token) => {
    const raw = intents.balancesByTokenId[token.id] ?? '0'
    let balance = 0n
    try {
      balance = BigInt(raw)
    } catch {
      balance = 0n
    }

    const formatted = trimFractionDigits(
      formatBaseUnits(balance, token.decimals),
      6,
    )

    return { token, balance, formatted }
  })

  const nonZeroRows = tokenRows.filter((t) => t.balance > 0n)
  const zeroRows = tokenRows.filter((t) => t.balance === 0n)

  return (
    <main className="mt-4 space-y-6">
      <section className="t-panel">
        <div className="flex items-start justify-between gap-3">
          <h2 className="t-panel-title">INTENTS BALANCES</h2>
          {hasActiveWallet && isSupportedActiveWallet ? (
            <button
              type="button"
              className="t-btn"
              disabled={intents.isLoading}
              onClick={() => void intents.refetch()}
            >
              REFRESH
            </button>
          ) : null}
        </div>

        {!hasActiveWallet ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view Intents balances.
          </div>
        ) : !isSupportedActiveWallet ? (
          <div className="mt-3 text-t10 text-muted">
            Intents balance view is supported for NEAR/EVM/Solana/Passkey
            wallets only.
          </div>
        ) : !intents.intentsAccountId ? (
          <div className="mt-3 text-t10 text-muted">
            Unable to derive Intents account ID for the connected wallet.
          </div>
        ) : intents.errorMessage ? (
          <div className="mt-3 t-panel text-red-700">
            {intents.errorMessage}
          </div>
        ) : intents.isLoading ? (
          <div className="mt-3 text-t10 text-muted">Loading…</div>
        ) : (
          <div className="mt-3 space-y-3 text-t10">
            <div className="flex items-start justify-between gap-3">
              <span className="font-bold">Intents account</span>
              <span className="min-w-0 truncate font-mono">
                <Address address={intents.intentsAccountId} />
              </span>
            </div>

            {nonZeroRows.length === 0 ? (
              <div className="text-t10 text-muted">No non-zero balances.</div>
            ) : (
              <div className="space-y-2">
                {nonZeroRows.map(({ token, formatted }) => (
                  <div
                    key={token.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      {token.icon ? (
                        <img
                          src={token.icon}
                          alt=""
                          className="h-4 w-4 rounded-full"
                        />
                      ) : null}
                      <span className="truncate font-bold">
                        {token.symbol} (
                        {getChainLabelFromSlug(token.blockchain)})
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatted}</span>
                  </div>
                ))}
              </div>
            )}

            {zeroRows.length > 0 ? (
              <details className="border border-ink bg-paper p-2">
                <summary className="cursor-pointer select-none font-bold text-t10">
                  Show zero balances ({zeroRows.length})
                </summary>
                <div className="mt-3 space-y-2">
                  {zeroRows.map(({ token, formatted }) => (
                    <div
                      key={token.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        {token.icon ? (
                          <img
                            src={token.icon}
                            alt=""
                            className="h-4 w-4 rounded-full"
                          />
                        ) : null}
                        <span className="truncate">
                          {token.symbol} (
                          {getChainLabelFromSlug(token.blockchain)})
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {formatted}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            {intents.errors.length > 0 ? (
              <details className="border border-ink bg-paper p-2 text-t9 text-muted">
                <summary className="cursor-pointer select-none font-bold">
                  Some balances failed to load ({intents.errors.length})
                </summary>
                <ul className="mt-3 list-disc space-y-1 pl-5">
                  {intents.errors.map((e) => (
                    <li key={e.tokenId} className="break-all">
                      {e.tokenId}: {e.message}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </section>

      {isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : error ? (
        <div className="t-panel text-red-700">{error.message}</div>
      ) : benchmarksQuery.data ? (
        <PnLDashboard
          benchmarks={benchmarksQuery.data}
          investments={investmentsQuery.data ?? []}
          intentsAccountId={intents.intentsAccountId}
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
