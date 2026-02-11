import { RefreshCw } from 'lucide-react'

import { BasketAmountInput } from './BasketAmountInput'
import {
  SignerDetails,
  SourcesBalancesDetails,
} from './BasketOrderPanelSections'
import type { FundingTokenBalance } from './BasketOrderPanelSections'

import type { useBasketOrderFormState } from '@/client/features/orders/hooks/useBasketOrderFormState'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

type BasketOrderFormState = ReturnType<typeof useBasketOrderFormState>

type DepositPrefill = {
  originAssetId?: string
  amount?: string
}

type SpendPresets = {
  pct25: string
  pct50: string
  max: string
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

type SpendPresetKey = keyof SpendPresets

const spendPresetConfigs: Array<{
  key: SpendPresetKey
  label: string
  title: string
}> = [
  {
    key: 'pct25',
    label: '25%',
    title: 'Set spend to 25% of Intents + wallet balance',
  },
  {
    key: 'pct50',
    label: '50%',
    title: 'Set spend to 50% of Intents + wallet balance',
  },
  { key: 'max', label: 'MAX', title: 'Use your full Intents + wallet balance' },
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

  const applySpendPreset = (nextAmount: string | undefined) => {
    if (!nextAmount) return
    form.setSpendAmount(nextAmount)
    actions.resetPreview()
  }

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
          <div className="t-panel focus-within:outline focus-within:outline-1 focus-within:outline-offset-2 focus-within:outline-ink">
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

              <div
                className="flex items-center justify-end sm:justify-start"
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
            </div>

            <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-t9 text-muted">
                <div>
                  Usable:{' '}
                  <span className="font-mono tabular-nums text-ink">
                    {form.intentsMaxSpendAmount ?? '—'}
                  </span>
                </div>
                <div>
                  Requested:{' '}
                  <span className="font-mono tabular-nums text-ink">
                    {form.spendAmount.trim() || '—'}
                  </span>
                </div>
                <div>
                  Shortfall:{' '}
                  <span className="font-mono tabular-nums text-ink">
                    {form.missingIntentsBalanceFormatted ?? '0'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {spendPresetConfigs.map(({ key, label, title }) => {
                  const presetValue = spendPresets?.[key]
                  return (
                    <button
                      key={key}
                      type="button"
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!presetValue || isPresetDisabledByState}
                      onClick={() => applySpendPreset(presetValue)}
                      title={title}
                    >
                      {label}
                    </button>
                  )
                })}

                <button
                  type="button"
                  disabled={!form.fundingSymbol}
                  onClick={() => {
                    actions.openDeposit({
                      originAssetId: form.preferredDepositTokenId ?? undefined,
                      amount:
                        form.suggestedDepositAmount ?? form.spendAmount.trim(),
                    })
                  }}
                  className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {form.missingIntentsBalanceFormatted && form.fundingSymbol
                    ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
                    : 'Deposit'}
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

        {form.fundingAllocationSummary ? (
          <div className="text-t9">
            Will use:{' '}
            <span className="font-mono tabular-nums">
              {form.fundingAllocationSummary}
            </span>
          </div>
        ) : null}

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
