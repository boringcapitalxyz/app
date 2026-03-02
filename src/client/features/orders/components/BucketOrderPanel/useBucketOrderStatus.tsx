import { getWalletTypeLabel } from './bucketOrderPanelShared'
import type { ReactNode } from 'react'

import type { StatusTone } from './bucketOrderPanelShared'

import type { SupportedFundingWalletType } from '@/client/features/orders/types'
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
  previewErrorMessage: string | null
  previewIsPending: boolean
}

function renderPreviewErrorMessage(message: string): ReactNode {
  const trimmed = message.trim()
  if (/amount too small for one or more routes/i.test(trimmed)) {
    return (
      <>
        Next: quote unavailable for tiny split routes. Increase amount or reduce
        split complexity.
      </>
    )
  }

  if (/quote service is temporarily unavailable/i.test(trimmed)) {
    return <>Next: quote service temporarily unavailable. Try again.</>
  }

  if (/failed to get quote/i.test(trimmed)) {
    return <>Next: quote unavailable for one or more routes. Try again.</>
  }

  if (/no liquidity/i.test(trimmed)) {
    return (
      <>
        Next: no liquidity on one or more routes. Try NEAR USDC/USDT or a
        different bucket.
      </>
    )
  }

  return <>Quote preview failed: {trimmed}</>
}

function buildBucketOrderStatus(
  args: BucketOrderStatusArgs,
): BucketOrderStatus {
  const {
    form,
    intents,
    previewErrorMessage,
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

  if (previewErrorMessage) {
    return {
      tone: 'error',
      message: renderPreviewErrorMessage(previewErrorMessage),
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
