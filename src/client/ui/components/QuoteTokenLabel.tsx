import { Identifier } from './Identifier'

type QuoteTokenLabelFallback = 'identifier' | 'raw'

export function QuoteTokenLabel(props: {
  assetId: string
  symbol?: string | null | undefined
  icon?: string | null | undefined
  className?: string
  fallback?: QuoteTokenLabelFallback
}) {
  const symbol = props.symbol?.trim()
  const icon = props.icon?.trim()
  const fallback = props.fallback ?? 'identifier'

  return (
    <span
      className={['flex items-center gap-2 truncate', props.className]
        .filter(Boolean)
        .join(' ')}
    >
      {icon ? <img src={icon} alt="" className="h-4 w-4 rounded-full" /> : null}
      {symbol ? (
        <span className="truncate">{symbol}</span>
      ) : fallback === 'raw' ? (
        <span className="truncate">{props.assetId}</span>
      ) : (
        <Identifier value={props.assetId} className="truncate" />
      )}
    </span>
  )
}
