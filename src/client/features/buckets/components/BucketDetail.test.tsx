import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BucketDetail } from './BucketDetail'
import type { Bucket } from '@/shared/domain/types'

function createBucket(): Bucket {
  return {
    id: 'bucket-1',
    name: 'Test Bucket',
    description: 'Test',
    riskTag: 'LOW',
    benchmarkIds: [],
    components: [
      { assetId: 'a', weightBps: 5000, token: { symbol: 'AAA' } },
      { assetId: 'b', weightBps: 5000, token: { symbol: 'BBB' } },
    ],
  }
}

describe('BucketDetail', () => {
  it('updates bar + other weights when typing allocation', () => {
    const bucket = createBucket()

    render(<BucketDetail bucket={bucket} />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    const bbbInput = screen.getByLabelText('Allocation for BBB')

    fireEvent.focus(aaaInput)
    fireEvent.change(aaaInput, { target: { value: '60' } })

    screen.getByTitle('AAA: 60.00%')
    screen.getByTitle('BBB: 40.00%')
    expect((bbbInput as HTMLInputElement).value).toBe('40.00')

    fireEvent.blur(aaaInput)
    expect((aaaInput as HTMLInputElement).value).toBe('60.00')
  })

  it('locks weights when rendered read-only', () => {
    const bucket = createBucket()

    render(<BucketDetail bucket={bucket} readOnly />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    fireEvent.change(aaaInput, { target: { value: '60' } })

    screen.getByTitle('AAA: 50.00%')
    expect((aaaInput as HTMLInputElement).value).toBe('50.00')
    expect((aaaInput as HTMLInputElement).disabled).toBe(true)
  })

  it('renders full-width BUCKET ME button and confirms action in dialog', () => {
    const onBucketMe = vi.fn()
    render(<BucketDetail bucket={createBucket()} onBucketMe={onBucketMe} />)

    const bucketMeButton = screen.getByRole('button', { name: 'BUCKET ME' })
    expect((bucketMeButton as HTMLButtonElement).className).toContain('w-full')

    fireEvent.click(bucketMeButton)

    screen.getByRole('dialog')
    screen.getByText(
      'This creates a draft investment from your current bucket allocation.',
    )

    fireEvent.click(screen.getByRole('button', { name: 'CONFIRM BUCKET ME' }))
    expect(onBucketMe).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows action messages when provided', () => {
    render(
      <BucketDetail
        bucket={createBucket()}
        onBucketMe={() => undefined}
        bucketMeBlockedReason="Connect your wallet to start an investment."
        bucketMeErrorMessage="Failed to create draft."
      />,
    )

    screen.getByText('Connect your wallet to start an investment.')
    screen.getByText('Failed to create draft.')
  })
})
