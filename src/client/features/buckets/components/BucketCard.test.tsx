import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BucketCard } from './BucketCard'
import type { ReactNode } from 'react'

import type { Bucket } from '@/shared/domain/types'

vi.mock('@tanstack/react-router', () => {
  return {
    Link: ({
      children,
      params,
      to,
    }: {
      children: ReactNode
      params?: { id?: string }
      to: string
    }) => <a href={to.replace('$id', params?.id ?? '')}>{children}</a>,
  }
})

describe('BucketCard', () => {
  it('renders the bucket name as the only navigation link', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
      ],
    }

    render(<BucketCard bucket={bucket} />)

    const bucketLink = screen.getByRole('link', { name: 'Test Bucket' })
    expect(bucketLink.getAttribute('href')).toBe('/buckets/b1')
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.queryByRole('link', { name: 'View Test Bucket' })).toBeNull()
  })

  it('renders token icons with object-contain styling (like CreateBucketDialog)', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
      ],
    }

    const { container } = render(<BucketCard bucket={bucket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
    expect(imgs[0].className).toContain('object-contain')
    expect(imgs[0].className).toContain('shrink-0')
    expect(imgs[0].className).not.toContain('rounded-full')
  })

  it('renders no placeholder when a token icon is missing', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
        {
          assetId: 'near:wrap',
          weightBps: 5000,
          token: { symbol: 'WRAP' },
        },
      ],
    }

    const { container } = render(<BucketCard bucket={bucket} />)
    const imgs = container.querySelectorAll('img')

    expect(imgs.length).toBe(1)
  })

  it('does not render composition percentages in the list card', () => {
    const bucket: Bucket = {
      id: 'b1',
      name: 'Test Bucket',
      description: 'Test',
      riskTag: 'custom',
      benchmarkIds: [],
      components: [
        {
          assetId: 'near:usdc',
          weightBps: 5000,
          token: { symbol: 'USDC', icon: 'https://example.com/usdc.png' },
        },
        {
          assetId: 'near:wrap',
          weightBps: 5000,
          token: { symbol: 'WRAP' },
        },
      ],
    }

    render(<BucketCard bucket={bucket} />)

    expect(screen.queryByText('50.00%')).toBeNull()
  })
})
