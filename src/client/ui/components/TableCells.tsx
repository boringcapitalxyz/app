import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { Address } from '@/client/ui/components/Address'
import { getChainIconSrcFromSlug } from '@/client/ui/lib/chainDisplay'

type WalletCellProps = {
  address: string
  chainType?: string
}

type BucketCellProps = {
  bucketId: string
  label: ReactNode
  link?: boolean
  className?: string
  tokenDetails?: Array<TokenSymbolDetail>
  showTokenDetails?: boolean
}

export type TokenSymbolDetail = {
  symbol: string
  icon?: string
}

function getChainIconSrc(chainType?: string): string | null {
  if (chainType === 'near') return getChainIconSrcFromSlug('near')
  if (chainType === 'solana') return getChainIconSrcFromSlug('sol')
  if (chainType === 'evm') return getChainIconSrcFromSlug('eth')
  return null
}

function renderTokenSymbolDetail(
  legs: Array<TokenSymbolDetail>,
): ReactNode | null {
  const normalized = legs
    .map((leg) => ({
      symbol: leg.symbol.trim(),
      icon: leg.icon?.trim() || undefined,
    }))
    .filter((leg) => leg.symbol.length > 0)

  if (!normalized.length) return null

  return (
    <span className="inline-flex items-center gap-1">
      {normalized.map((leg, idx) => (
        <span
          key={`${leg.symbol}:${idx}`}
          className="inline-flex items-center gap-1"
        >
          {leg.icon ? (
            <img
              src={leg.icon}
              alt={`${leg.symbol} token`}
              className="h-4 w-4 shrink-0 object-contain"
            />
          ) : null}
          <span>{leg.symbol}</span>
          {idx < normalized.length - 1 ? (
            <span className="text-muted">/</span>
          ) : null}
        </span>
      ))}
    </span>
  )
}

export function WalletCell({ address, chainType }: WalletCellProps) {
  const chainIconSrc = getChainIconSrc(chainType)

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      {chainIconSrc && chainType ? (
        <img
          src={chainIconSrc}
          alt={`${chainType.toUpperCase()} chain`}
          className="h-3.5 w-3.5 shrink-0 object-contain"
        />
      ) : null}
      <Address address={address} />
    </span>
  )
}

export function BucketCell({
  bucketId,
  label,
  link = false,
  className,
  tokenDetails,
  showTokenDetails = false,
}: BucketCellProps) {
  const classes = className ?? ''
  const detailLabel =
    showTokenDetails && tokenDetails
      ? renderTokenSymbolDetail(tokenDetails)
      : null
  const resolvedLabel = detailLabel ?? label

  if (!link) return <span className={classes}>{resolvedLabel}</span>
  const linkClassName = ['t-link', classes].filter(Boolean).join(' ')

  return (
    <Link to="/buckets/$id" params={{ id: bucketId }} className={linkClassName}>
      {resolvedLabel}
    </Link>
  )
}
