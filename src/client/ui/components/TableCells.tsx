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
}

function getChainIconSrc(chainType?: string): string | null {
  if (chainType === 'near') return getChainIconSrcFromSlug('near')
  if (chainType === 'solana') return getChainIconSrcFromSlug('sol')
  if (chainType === 'evm') return getChainIconSrcFromSlug('eth')
  return null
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
}: BucketCellProps) {
  const classes = className ?? ''
  if (!link) return <span className={classes}>{label}</span>
  const linkClassName = ['t-link', classes].filter(Boolean).join(' ')

  return (
    <Link to="/buckets/$id" params={{ id: bucketId }} className={linkClassName}>
      {label}
    </Link>
  )
}
