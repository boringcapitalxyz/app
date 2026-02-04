import { useEffect, useMemo } from 'react'
import { useMutation } from '@tanstack/react-query'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { useBasketOrderFormState } from '@/client/features/orders/hooks/useBasketOrderFormState'
import { useIntentsBalances } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { formatBaseUnits } from '@/shared/domain/units'

function getWalletTypeLabel(type: SupportedFundingWalletType): string {
  if (type === 'near') return 'NEAR'
  if (type === 'solana') return 'Solana'
  if (type === 'webauthn') return 'Passkey'
  return 'EVM'
}

export function BasketOrderPanel({
  basketId,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  onOpenDeposit,
  onOpenConfirm,
}: {
  basketId: string
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  onOpenDeposit: (prefill: { originAssetId?: string; amount?: string }) => void
  onOpenConfirm: (args: {
    preview: QuotePreview
    fundingToken: DepositToken
    inputs: {
      basketId: string
      spendAmount: string
      slippageBps: number
      signerChainType: SupportedFundingWalletType
      signerAddress: string
      funding:
        | { mode: 'SINGLE'; fundingTokenId: string }
        | {
            mode: 'MULTI'
            allocations: Array<{ fundingTokenId: string; amountBase: string }>
          }
    }
  }) => void
}) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const nearAddress = wallet.statesByChain.near?.address ?? null
  const evmAddress = wallet.statesByChain.evm?.address ?? null
  const solanaAddress = wallet.statesByChain.solana?.address ?? null
  const webauthnAddress = wallet.statesByChain.webauthn?.address ?? null

  const isExecutionWalletConnected = Boolean(
    nearAddress || evmAddress || solanaAddress || webauthnAddress,
  )

  const signerChainType = useMemo<SupportedFundingWalletType | null>(() => {
    if (wallet.state.chainType === 'near' && nearAddress) return 'near'
    if (wallet.state.chainType === 'evm' && evmAddress) return 'evm'
    if (wallet.state.chainType === 'solana' && solanaAddress) return 'solana'
    if (wallet.state.chainType === 'webauthn' && webauthnAddress)
      return 'webauthn'
    if (nearAddress) return 'near'
    if (evmAddress) return 'evm'
    if (solanaAddress) return 'solana'
    if (webauthnAddress) return 'webauthn'
    return null
  }, [
    evmAddress,
    nearAddress,
    solanaAddress,
    wallet.state.chainType,
    webauthnAddress,
  ])

  const signerWalletState = useMemo(() => {
    if (!signerChainType) return null
    return wallet.statesByChain[signerChainType] ?? null
  }, [signerChainType, wallet.statesByChain])

  const signerAddress = useMemo(() => {
    if (!signerChainType) return null
    if (signerChainType === 'near') return nearAddress
    if (signerChainType === 'evm') return evmAddress
    if (signerChainType === 'webauthn') return webauthnAddress
    return solanaAddress
  }, [evmAddress, nearAddress, signerChainType, solanaAddress, webauthnAddress])

  const intents = useIntentsBalances({ walletState: signerWalletState })

  const form = useBasketOrderFormState({
    tokens: intents.tokens,
    balancesByTokenId: intents.balancesByTokenId,
    defaultFundingTokenId,
    defaultSpendAmount,
    defaultSlippageBps,
    signerChainType,
    intentsAccountId: intents.intentsAccountId,
    intentsIsLoading: intents.isLoading,
    intentsErrorMessage: intents.errorMessage,
  })

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const canonicalFundingDecimals = form.canonicalFundingDecimals

  useEffect(() => {
    form.reset()
    previewMutation.reset()
  }, [
    basketId,
    defaultSlippageBps,
    defaultSpendAmount,
    form.reset,
    previewMutation.reset,
  ])

  const canReview =
    Boolean(form.fundingSymbol) &&
    Boolean(signerChainType) &&
    Boolean(signerAddress) &&
    Boolean(intents.intentsAccountId) &&
    Boolean(form.intentsBalanceBaseCanonical !== null) &&
    form.fundingAllocations.length > 0 &&
    form.spendAmountBaseCanonical !== null &&
    form.missingIntentsBalanceBaseCanonical === 0n

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>

      <div className="mt-4 grid gap-3 text-t10">
        <label className="flex flex-col gap-1">
          <span className="font-bold">Funding asset</span>
          <div className="flex items-center gap-2">
            {form.fundingSymbolOptions.length === 0 ? (
              <div className="t-input text-muted">No funding assets</div>
            ) : (
              <TokenSymbolTabs
                value={form.fundingSymbol}
                options={form.fundingSymbolOptions}
                onChange={(next) => {
                  form.setFundingSymbol(next)
                  previewMutation.reset()
                }}
                testId="basket-funding-symbol"
              />
            )}
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Spend amount</span>
          <div className="flex gap-2">
            <input
              className="t-input min-w-0 flex-1"
              value={form.spendAmount}
              onChange={(e) => form.setSpendAmount(e.target.value)}
              placeholder="e.g. 100"
              inputMode="decimal"
            />
            <button
              type="button"
              disabled={
                !form.intentsMaxSpendAmount ||
                intents.isLoading ||
                Boolean(intents.errorMessage)
              }
              onClick={() =>
                form.setSpendAmount(
                  form.intentsMaxSpendAmount ?? form.spendAmount,
                )
              }
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              title={
                signerChainType
                  ? signerAddress
                    ? 'Use your full Intents balance'
                    : `Connect your ${getWalletTypeLabel(
                        signerChainType,
                      )} wallet to use MAX`
                  : 'Connect a supported wallet to use MAX'
              }
            >
              MAX
            </button>
          </div>

          {form.isSpendAmountTooPrecise ? (
            <div className="text-t9 text-red-700">
              Max decimal places for {form.fundingSymbol} is{' '}
              {form.canonicalFundingDecimals ?? 0} (minimum across chains).
            </div>
          ) : null}

          {!signerChainType || !signerAddress ? (
            <div className="text-t9 text-muted">
              Connect an EVM, Solana, NEAR, or Passkey wallet to view balances.
            </div>
          ) : (
            <div className="space-y-1 text-t9 text-muted">
              {intents.isLoading ? (
                <div>Fetching Intents balances…</div>
              ) : intents.errorMessage ? (
                <div className="text-red-700">Intents balances unavailable</div>
              ) : form.intentsMaxSpendAmount ? (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    Intents (usable):{' '}
                    <span className="font-mono tabular-nums">
                      {form.intentsMaxSpendAmount}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="t-btn"
                    onClick={() => void intents.refetch()}
                    disabled={intents.isLoading}
                  >
                    Refresh
                  </button>
                </div>
              ) : null}

              {!intents.isLoading &&
              !intents.errorMessage &&
              form.fundingSymbol &&
              canonicalFundingDecimals !== null ? (
                <div className="space-y-2">
                  <table className="w-full border border-ink bg-paper text-t9">
                    <thead>
                      <tr className="border-b border-ink font-bold">
                        <th className="px-2 py-1 text-left">Chain</th>
                        <th className="px-2 py-1 text-left">Decimals</th>
                        <th className="px-2 py-1 text-right">Balance</th>
                        <th className="px-2 py-1 text-right">
                          Usable (min dp)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.tokenBalances.map(
                        ({
                          token,
                          balanceBaseNative,
                          balanceBaseCanonical,
                        }) => {
                          if (balanceBaseNative <= 0n) return null
                          return (
                            <tr
                              key={token.id}
                              className="border-b border-ink last:border-b-0"
                            >
                              <td className="px-2 py-1">
                                {getChainLabelFromSlug(token.blockchain)}
                              </td>
                              <td className="px-2 py-1">{token.decimals}</td>
                              <td className="px-2 py-1 text-right font-mono tabular-nums">
                                {formatBaseUnits(
                                  balanceBaseNative,
                                  token.decimals,
                                )}
                              </td>
                              <td className="px-2 py-1 text-right font-mono tabular-nums">
                                {formatBaseUnits(
                                  balanceBaseCanonical,
                                  canonicalFundingDecimals,
                                )}
                              </td>
                            </tr>
                          )
                        },
                      )}
                    </tbody>
                  </table>

                  {form.hasMixedFundingDecimals ? (
                    <div className="t-panel text-t9 text-muted">
                      Totals and allocations use {canonicalFundingDecimals}{' '}
                      decimals (minimum across chains). “Usable” amounts are
                      rounded down per chain.
                    </div>
                  ) : null}

                  {form.fundingAllocationSummary ? (
                    <div>
                      Will use:{' '}
                      <span className="font-mono tabular-nums">
                        {form.fundingAllocationSummary}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </label>

        {form.missingIntentsBalanceFormatted ? (
          <div className="t-panel">
            Deposit at least{' '}
            <span className="font-mono tabular-nums">
              {form.missingIntentsBalanceFormatted}
            </span>{' '}
            {form.fundingSymbol} into your Intents account to execute.
          </div>
        ) : null}

        <details className="border border-ink bg-paper p-2 text-t10">
          <summary className="cursor-pointer select-none font-bold">
            Advanced
          </summary>
          <div className="mt-3 grid gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-bold">Slippage (bps)</span>
              <input
                className="t-input"
                value={form.slippageBps}
                onChange={(e) => form.setSlippageBps(e.target.value)}
                placeholder="e.g. 50"
                inputMode="numeric"
              />
            </label>
          </div>
        </details>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={!form.fundingSymbol}
            onClick={() =>
              onOpenDeposit({
                originAssetId: form.preferredDepositTokenId ?? undefined,
                amount: form.suggestedDepositAmount ?? form.spendAmount.trim(),
              })
            }
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          >
            Deposit
          </button>

          <button
            type="button"
            disabled={!canReview || previewMutation.isPending}
            onClick={() => {
              if (!signerChainType) return
              if (!signerAddress) return
              if (!intents.intentsAccountId) return
              if (form.fundingAllocations.length === 0) return

              previewMutation.mutate(
                {
                  basketId,
                  funding: {
                    mode: 'MULTI',
                    allocations: form.fundingAllocations.map((a) => ({
                      fundingTokenId: a.token.id,
                      amountBase: a.amountBase.toString(),
                    })),
                  },
                  spendAmount: form.spendAmount.trim(),
                  slippageBps: form.parsedSlippageBps,
                  intentsAccountId: intents.intentsAccountId,
                  depositType: 'INTENTS',
                },
                {
                  onSuccess: (preview) => {
                    const fundingToken =
                      form.symbolTokens.find((t) => t.icon) ??
                      form.symbolTokens.at(0)
                    if (!fundingToken) return

                    onOpenConfirm({
                      preview,
                      fundingToken,
                      inputs: {
                        basketId,
                        spendAmount: form.spendAmount.trim(),
                        slippageBps: form.parsedSlippageBps,
                        signerChainType,
                        signerAddress,
                        funding: {
                          mode: 'MULTI',
                          allocations: form.fundingAllocations.map((a) => ({
                            fundingTokenId: a.token.id,
                            amountBase: a.amountBase.toString(),
                          })),
                        },
                      },
                    })
                  },
                },
              )
            }}
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {previewMutation.isPending ? 'Reviewing…' : 'Review'}
          </button>
        </div>

        {previewMutation.error ? (
          <div className="t-panel text-red-700">
            {previewMutation.error.message}
          </div>
        ) : null}

        {!form.fundingSymbol ? (
          <div className="text-t9 text-muted">
            Select a funding asset to continue.
          </div>
        ) : !signerChainType ? (
          <div className="t-panel text-red-700">
            Connect an EVM, Solana, NEAR, or Passkey wallet to review.
          </div>
        ) : !signerAddress ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(signerChainType)} wallet to review.
          </div>
        ) : form.isSpendAmountTooPrecise ? (
          <div className="t-panel text-red-700">
            Max decimal places for {form.fundingSymbol} is{' '}
            {form.canonicalFundingDecimals ?? 0} (minimum across chains).
          </div>
        ) : !form.spendAmountBaseCanonical ? (
          <div className="t-panel text-red-700">
            Enter a valid spend amount.
          </div>
        ) : !intents.intentsAccountId ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(signerChainType)} wallet to review.
          </div>
        ) : form.missingIntentsBalanceFormatted ? (
          <div className="t-panel text-red-700">
            Deposit {form.missingIntentsBalanceFormatted} {form.fundingSymbol}{' '}
            to your Intents account before reviewing.
          </div>
        ) : null}
      </div>

      {!isExecutionWalletConnected ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-paper/95 p-3">
          <div className="w-full max-w-md border border-ink bg-paper p-3 text-t10">
            <div className="font-bold">
              Connect an EVM, Solana, NEAR, or Passkey wallet
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="t-btn t-btn-primary"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }
                  requestConnectWalletOpen()
                }}
              >
                SIGN IN
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
