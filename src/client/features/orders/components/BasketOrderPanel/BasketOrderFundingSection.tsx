import { RefreshCw } from 'lucide-react'

import { BasketAmountInput } from './BasketAmountInput'
import { BasketOrderFundingSlider } from './BasketOrderFundingSlider'
import {
  SignerDetails,
  SourcesBalancesDetails,
} from './BasketOrderPanelSections'
import type { BasketOrderFundingSliderStop } from './BasketOrderFundingSlider'
import type { FundingTokenBalance } from './BasketOrderPanelSections'

import type { useBasketOrderFormState } from '@/client/features/orders/hooks/useBasketOrderFormState'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'
import { formatBaseUnits } from '@/shared/domain/units'

type BasketOrderFormState = ReturnType<typeof useBasketOrderFormState>

type DepositPrefill = {
  originAssetId?: string
  amount?: string
}

type SpendPresets = {
  pct25: string
  pct50: string
  maxIntents: string
  maxWithWallet: string
  pct25BaseCanonical: bigint
  pct50BaseCanonical: bigint
  maxIntentsBaseCanonical: bigint
  maxWithWalletBaseCanonical: bigint
  hasWalletExtension: boolean
}

type FundingSectionIntentsState = {
  accountId: string | null
  isLoading: boolean
  errorMessage: string | null
}

type FundingSectionSignerState = {
  connectedSigners: Array<SupportedFundingWalletType>
  chainType: SupportedFundingWalletType | null
  displayAddress: string | null
  address: string | null
}

type FundingSectionActions = {
  refresh: () => void
  resetPreview: () => void
  selectSigner: (type: SupportedFundingWalletType) => void
  openDeposit: (prefill: DepositPrefill) => void
}

type SpendPresetKey = 'pct25' | 'pct50' | 'maxIntents'

const spendPresetConfigs: Array<{
  key: SpendPresetKey
  label: string
  title: string
}> = [
  {
    key: 'pct25',
    label: '25%',
    title: 'Set spend to 25% of Intents balance',
  },
  {
    key: 'pct50',
    label: '50%',
    title: 'Set spend to 50% of Intents balance',
  },
  {
    key: 'maxIntents',
    label: 'MAX',
    title: 'Use your full Intents balance',
  },
]

export function BasketOrderFundingSection({
  spendAmountInputId,
  form,
  spendPresets,
  intents,
  signer,
  positiveTokenBalances,
  isRefreshing,
  actions,
}: {
  spendAmountInputId: string
  form: BasketOrderFormState
  spendPresets: SpendPresets | null
  intents: FundingSectionIntentsState
  signer: FundingSectionSignerState
  positiveTokenBalances: Array<FundingTokenBalance>
  isRefreshing: boolean
  actions: FundingSectionActions
}) {
  const isPresetDisabledByState =
    intents.isLoading || Boolean(intents.errorMessage)

  const requestedBaseCanonical = form.spendAmountBaseCanonical
  const controlDisabled =
    isPresetDisabledByState ||
    spendPresets === null ||
    form.canonicalFundingDecimals === null
  const sliderMaxBaseCanonical = spendPresets?.maxWithWalletBaseCanonical ?? 0n
  const selectedPresetKey: SpendPresetKey | null =
    spendPresets === null || requestedBaseCanonical === null
      ? null
      : requestedBaseCanonical === spendPresets.pct25BaseCanonical
        ? 'pct25'
        : requestedBaseCanonical === spendPresets.pct50BaseCanonical
          ? 'pct50'
          : requestedBaseCanonical === spendPresets.maxIntentsBaseCanonical
            ? 'maxIntents'
            : null
  const hasDepositAction =
    Boolean(form.fundingSymbol) && Boolean(form.missingIntentsBalanceFormatted)
  const dynamicActionLabel =
    hasDepositAction && form.fundingSymbol
      ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
      : 'MAX + Wallet'
  const fundingSymbolIcon = form.fundingSymbolOptions.find(
    (option) => option.symbol === form.fundingSymbol,
  )?.icon
  const sliderValueText = form.fundingSymbol
    ? `${form.requestedAmountFormatted ?? (form.spendAmount.trim() || '0')} ${form.fundingSymbol}`
    : (form.requestedAmountFormatted ?? (form.spendAmount.trim() || '0'))
  const intentsBalanceForEquation = intents.isLoading
    ? '...'
    : intents.errorMessage
      ? 'UNAVAILABLE'
      : (form.intentsUsableFormatted ?? form.intentsMaxSpendAmount ?? '—')
  const walletBalanceForEquation = form.walletAvailableFormatted ?? '—'
  const totalBalanceForEquation = intents.isLoading
    ? '...'
    : intents.errorMessage
      ? 'UNAVAILABLE'
      : (form.totalAvailableFormatted ?? '—')

  const applySpendPreset = (nextAmount: string | undefined) => {
    if (!nextAmount) return
    form.setSpendAmount(nextAmount)
    actions.resetPreview()
  }

  const applySpendPresetBaseCanonical = (
    amountBaseCanonical: bigint | undefined,
  ) => {
    if (
      amountBaseCanonical === undefined ||
      form.canonicalFundingDecimals === null
    ) {
      return
    }
    applySpendPreset(
      formatBaseUnits(amountBaseCanonical, form.canonicalFundingDecimals),
    )
  }

  const sliderStops: Array<BasketOrderFundingSliderStop> =
    spendPresets === null
      ? []
      : [
          {
            key: 'pct25',
            amountBaseCanonical: spendPresets.pct25BaseCanonical,
            label: 'Set funding to 25% of Intents balance',
          },
          {
            key: 'pct50',
            amountBaseCanonical: spendPresets.pct50BaseCanonical,
            label: 'Set funding to 50% of Intents balance',
          },
          {
            key: 'max-intents',
            amountBaseCanonical: spendPresets.maxIntentsBaseCanonical,
            label: 'Set funding to max Intents balance',
          },
          ...(spendPresets.hasWalletExtension
            ? [
                {
                  key: 'max-wallet',
                  amountBaseCanonical: spendPresets.maxWithWalletBaseCanonical,
                  label: 'Set funding to max Intents plus wallet balance',
                },
              ]
            : []),
        ]

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <div className="t-panel-title">FUNDING</div>
        <button
          type="button"
          className="t-btn inline-flex items-center justify-center"
          disabled={intents.isLoading || isRefreshing}
          onClick={actions.refresh}
          title="Refresh deposit tokens + Intents balances"
          aria-label="Refresh"
        >
          <RefreshCw
            className={[
              'h-4 w-4',
              intents.isLoading || isRefreshing ? 'animate-spin' : '',
            ].join(' ')}
            aria-hidden="true"
          />
          <span className="sr-only">Refresh</span>
        </button>
      </div>

      <div className="mt-3 grid gap-3">
        <div>
          <div className="t-panel">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
              <BasketAmountInput
                id={spendAmountInputId}
                value={form.spendAmount}
                onChange={(e) => {
                  form.setSpendAmount(e.target.value)
                  actions.resetPreview()
                }}
                placeholder="100"
                inputMode="decimal"
                aria-label="Spend amount"
              />

              <div className="flex min-w-0 flex-1 flex-col items-end gap-1">
                <div
                  className="flex items-center justify-end self-end"
                  role="group"
                  aria-label="Funding asset"
                >
                  {form.fundingSymbolOptions.length === 0 ? (
                    <div className="t-input text-muted">No funding assets</div>
                  ) : (
                    <TokenSymbolTabs
                      value={form.fundingSymbol}
                      options={form.fundingSymbolOptions}
                      onChange={(next) => {
                        form.setFundingSymbol(next)
                        actions.resetPreview()
                      }}
                      testId="basket-funding-symbol"
                    />
                  )}
                </div>

                <div
                  data-testid="basket-balance-equation"
                  className="w-full self-end text-right text-t9 font-mono tabular-nums"
                >
                  <div>
                    <span className="text-muted">Intents:</span>{' '}
                    <span className="text-ink">
                      {intentsBalanceForEquation}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">Wallet:</span>{' '}
                    <span className="text-ink">{walletBalanceForEquation}</span>
                  </div>
                  <div>
                    <span className="text-muted">Total:</span>{' '}
                    <span className="text-ink">{totalBalanceForEquation}</span>
                    {form.fundingSymbol ? (
                      <>
                        {' '}
                        <span className="text-muted">{form.fundingSymbol}</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-2 space-y-2">
              <BasketOrderFundingSlider
                requestedBaseCanonical={requestedBaseCanonical}
                sliderMaxBaseCanonical={sliderMaxBaseCanonical}
                sliderStops={sliderStops}
                controlDisabled={controlDisabled}
                sliderValueText={sliderValueText}
                onApplyBaseCanonical={applySpendPresetBaseCanonical}
              />

              <div className="grid min-h-10 auto-rows-[2.5rem] grid-cols-2 gap-2 sm:grid-cols-4">
                {spendPresetConfigs.map(({ key, label, title }) => {
                  const presetValue = spendPresets?.[key]
                  const isActive = selectedPresetKey === key

                  return (
                    <button
                      key={key}
                      type="button"
                      className={[
                        't-btn w-full min-h-10 text-center leading-tight focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                        isActive ? 't-btn-primary' : '',
                      ].join(' ')}
                      disabled={!presetValue || controlDisabled}
                      onClick={() => applySpendPreset(presetValue)}
                      title={title}
                    >
                      {label}
                    </button>
                  )
                })}

                <button
                  type="button"
                  disabled={controlDisabled || !form.fundingSymbol}
                  onClick={() => {
                    if (hasDepositAction) {
                      actions.openDeposit({
                        originAssetId:
                          form.preferredDepositTokenId ?? undefined,
                        amount:
                          form.missingIntentsBalanceFormatted ?? undefined,
                      })
                      return
                    }
                    applySpendPreset(spendPresets?.maxWithWallet)
                  }}
                  className={[
                    't-btn w-full min-h-10 text-center leading-tight focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                    hasDepositAction ? 't-btn-primary' : '',
                  ].join(' ')}
                  aria-label={dynamicActionLabel}
                  title={
                    hasDepositAction
                      ? 'Deposit to cover the Intents shortfall'
                      : 'Use max Intents + wallet balance'
                  }
                >
                  {hasDepositAction ? (
                    <span className="flex flex-col items-start gap-0.5">
                      <span>Deposit</span>
                      <span className="inline-flex items-center gap-1">
                        <span>{form.missingIntentsBalanceFormatted}</span>
                        <span>{form.fundingSymbol}</span>
                        {fundingSymbolIcon ? (
                          <img
                            src={fundingSymbolIcon}
                            alt=""
                            className="h-3 w-3 object-contain"
                          />
                        ) : null}
                      </span>
                    </span>
                  ) : (
                    'MAX + Wallet'
                  )}
                </button>
              </div>
            </div>

            {form.isSpendAmountTooPrecise ? (
              <div className="mt-2 text-t9 text-red-700">
                Max decimal places for {form.fundingSymbol} is{' '}
                {form.canonicalFundingDecimals ?? 0} (minimum across chains).
              </div>
            ) : null}
          </div>
        </div>

        <SignerDetails
          connectedSigners={signer.connectedSigners}
          signerChainType={signer.chainType}
          onSelectSigner={actions.selectSigner}
          signerDisplayAddress={signer.displayAddress}
          signerAddress={signer.address}
          intentsAccountId={intents.accountId}
          intentsIsLoading={intents.isLoading}
          intentsErrorMessage={intents.errorMessage}
        />

        <SourcesBalancesDetails
          signerChainType={signer.chainType}
          signerAddress={signer.address}
          intentsIsLoading={intents.isLoading}
          intentsErrorMessage={intents.errorMessage}
          fundingSymbol={form.fundingSymbol}
          canonicalFundingDecimals={form.canonicalFundingDecimals}
          positiveTokenBalances={positiveTokenBalances}
          hasMixedFundingDecimals={form.hasMixedFundingDecimals}
        />

        <details className="text-t10">
          <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
            Advanced
          </summary>
          <div className="mt-3 grid gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-bold">Slippage (bps)</span>
              <input
                className="t-input"
                value={form.slippageBps}
                onChange={(e) => {
                  form.setSlippageBps(e.target.value)
                  actions.resetPreview()
                }}
                placeholder="50"
                inputMode="numeric"
              />
              <div className="text-t9 text-muted">
                Higher slippage increases execution chance but may worsen price.
              </div>
            </label>
          </div>
        </details>
      </div>
    </section>
  )
}
