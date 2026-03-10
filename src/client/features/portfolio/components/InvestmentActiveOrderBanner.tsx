import { Link } from '@tanstack/react-router'

import { Identifier } from '@/client/ui/components/Identifier'

type InvestmentActiveOrderBannerProps = {
  activeOrderId: string | null
  showActiveOrderBanner: boolean
  showVerificationError: boolean
}

export function InvestmentActiveOrderBanner(
  props: InvestmentActiveOrderBannerProps,
) {
  if (props.showActiveOrderBanner && props.activeOrderId) {
    return (
      <div className="t-panel text-t10">
        Order in progress:{' '}
        <Link
          to="/orders/$id"
          params={{ id: props.activeOrderId }}
          className="t-link"
        >
          <Identifier value={props.activeOrderId} />
        </Link>
      </div>
    )
  }

  if (props.showVerificationError) {
    return (
      <div className="t-panel text-t10 text-muted">
        Unable to load the latest stored order status.
      </div>
    )
  }

  return null
}
