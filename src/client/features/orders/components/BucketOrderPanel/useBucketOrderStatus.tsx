import { getWalletTypeLabel } from './bucketOrderPanelShared'
import type { ReactNode } from 'react'

import type { StatusTone } from './bucketOrderPanelShared'

import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { TokenAmount } from '@/client/ui/components/TokenAmount'

type BucketOrderStatus = {
  tone: StatusTone
  message: ReactNode
}

type BucketOrderStatusFormState = {
  canonicalFundingDecimals: number | null
  fundingSymbol: string
  isSpendAmountTooPrecise: boolean
  isSpendAmountValid: boolean
  missingIntentsBalanceFormatted: string | null
}

type BucketOrderStatusIntentsState = {
  intentsAccountId: string | null
  isLoading: boolean
  errorMessage: string | null
}

type BucketOrderStatusArgs = {
  form: BucketOrderStatusFormState
  signerChainType: SupportedFundingWalletType | null
  signerAddress: string | null
  intents: BucketOrderStatusIntentsState
  previewError: PresentedAppError | null
  previewIsPending: boolean
}

function renderPreviewError(previewError: PresentedAppError): ReactNode {
  const { appError, message } = previewError

  if (
    appError.machine.domain === 'QUOTE' &&
    appError.machine.reason === 'ROUTE_AMOUNT_TOO_SMALL'
  ) {
    return (
      <>
        Next: quote unavailable for tiny split routes. Increase amount or reduce
        split complexity.
      </>
    )
  }

  if (
    appError.machine.domain === 'QUOTE' &&
    (appError.machine.reason === 'UPSTREAM_UNAVAILABLE' ||
      appError.machine.reason === 'RATE_LIMITED')
  ) {
    return <>Next: quote service temporarily unavailable. Try again.</>
  }

  if (
    appError.machine.domain === 'QUOTE' &&
    appError.machine.reason === 'REQUEST_FAILED'
  ) {
    return <>Next: quote unavailable for one or more routes. Try again.</>
  }

  if (
    appError.machine.domain === 'QUOTE' &&
    appError.machine.reason === 'NO_LIQUIDITY'
  ) {
    return (
      <>
        Next: no liquidity on one or more routes. Try NEAR USDC/USDT or a
        different bucket.
      </>
    )
  }

  return <>Quote preview failed: {message}</>
}

function buildBucketOrderStatus(
  args: BucketOrderStatusArgs,
): BucketOrderStatus {
  const {
    form,
    intents,
    previewError,
    previewIsPending,
    signerAddress,
    signerChainType,
  } = args

  if (!form.fundingSymbol) {
    return { tone: 'muted', message: <>Next: select a funding asset.</> }
  }

  if (!signerChainType) {
    return {
      tone: 'error',
      message: <>Next: connect an EVM, Solana, NEAR, or Passkey wallet.</>,
    }
  }

  if (!signerAddress) {
    return {
      tone: 'error',
      message: (
        <>Next: connect your {getWalletTypeLabel(signerChainType)} wallet.</>
      ),
    }
  }

  if (intents.isLoading) {
    return { tone: 'muted', message: <>Next: fetching Intents balances…</> }
  }

  if (intents.errorMessage) {
    return {
      tone: 'error',
      message: <>Next: balances unavailable. Try Refresh or reconnect.</>,
    }
  }

  if (form.isSpendAmountTooPrecise) {
    return {
      tone: 'error',
      message: (
        <>
          Next: max decimal places for {form.fundingSymbol} is{' '}
          {form.canonicalFundingDecimals ?? 0}.
        </>
      ),
    }
  }

  if (!form.isSpendAmountValid) {
    return { tone: 'error', message: <>Next: enter a valid spend amount.</> }
  }

  if (!intents.intentsAccountId) {
    return {
      tone: 'error',
      message: (
        <>
          Next: connect your {getWalletTypeLabel(signerChainType)} wallet to
          derive an Intents account.
        </>
      ),
    }
  }

  if (form.missingIntentsBalanceFormatted) {
    return {
      tone: 'error',
      message: (
        <>
          Next: deposit{' '}
          <span className="font-mono tabular-nums">
            <TokenAmount value={form.missingIntentsBalanceFormatted} />
          </span>{' '}
          {form.fundingSymbol} into Intents to execute.
        </>
      ),
    }
  }

  if (previewError) {
    return {
      tone: 'error',
      message: renderPreviewError(previewError),
    }
  }

  if (previewIsPending) {
    return { tone: 'muted', message: <>Next: fetching quote preview…</> }
  }

  return { tone: 'muted', message: <>Ready to review quote.</> }
}

export function useBucketOrderStatus(
  args: BucketOrderStatusArgs,
): BucketOrderStatus {
  return buildBucketOrderStatus(args)
}
