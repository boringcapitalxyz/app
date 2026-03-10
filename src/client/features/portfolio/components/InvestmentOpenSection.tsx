import { useState } from 'react'

import { useInvestmentInvestFlow } from '../hooks/useInvestmentInvestFlow'
import { InvestConfirmDialog } from './InvestConfirmDialog'

import type { Bucket } from '@/shared/domain/types'
import { BucketDetail } from '@/client/features/buckets'
import { DepositWidget } from '@/client/features/deposit'
import { BucketOrderPanel } from '@/client/features/orders'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'

type DepositPrefill = {
  originAssetId?: string
  amount?: string
}

type InvestmentOpenSectionProps = {
  investmentId: string
  bucket: Bucket
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  isRefreshing: boolean
}

export function InvestmentOpenSection(props: InvestmentOpenSectionProps) {
  const [depositPrefill, setDepositPrefill] = useState<DepositPrefill | null>(
    null,
  )
  const [postDepositRefreshNonce, setPostDepositRefreshNonce] = useState(0)
  const investFlow = useInvestmentInvestFlow({
    investmentId: props.investmentId,
  })

  return (
    <>
      <BucketDetail
        bucket={props.bucket}
        readOnly
        headerRight={<InlineLoadingIndicator isLoading={props.isRefreshing} />}
      />

      <BucketOrderPanel
        investmentId={props.investmentId}
        bucketId={props.bucket.id}
        components={props.bucket.components.map((component) => ({
          assetId: component.assetId,
          weightBps: component.weightBps,
        }))}
        defaultFundingTokenId={props.defaultFundingTokenId}
        defaultSpendAmount={props.defaultSpendAmount}
        defaultSlippageBps={props.defaultSlippageBps}
        postDepositRefreshNonce={postDepositRefreshNonce}
        onOpenDeposit={(prefill) => setDepositPrefill(prefill)}
        onOpenConfirm={investFlow.onOpenConfirm}
      />

      {depositPrefill ? (
        <DepositWidget
          key={`deposit:${depositPrefill.originAssetId ?? ''}:${depositPrefill.amount ?? ''}`}
          isOpen
          onDepositSuccess={() =>
            setPostDepositRefreshNonce((prev) => prev + 1)
          }
          onClose={() => setDepositPrefill(null)}
          prefill={depositPrefill}
        />
      ) : null}

      <InvestConfirmDialog
        {...investFlow.dialogProps}
        linkedInvestmentId={props.investmentId}
      />
    </>
  )
}
