import type { Bucket } from '@/shared/domain/types'
import { BucketDetail } from '@/client/features/buckets'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'

type InvestmentClosedDraftSectionProps = {
  bucket: Bucket
  isRefreshing: boolean
}

export function InvestmentClosedDraftSection(
  props: InvestmentClosedDraftSectionProps,
) {
  return (
    <>
      <div className="t-panel text-t10 text-muted">
        This draft investment was closed before funding. No execution order was
        created for this investment.
      </div>

      <BucketDetail
        bucket={props.bucket}
        readOnly
        headerRight={<InlineLoadingIndicator isLoading={props.isRefreshing} />}
      />
    </>
  )
}
