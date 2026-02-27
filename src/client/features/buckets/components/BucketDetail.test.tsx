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
  it('keeps other weights unchanged when typing allocation', () => {
    const bucket = createBucket()

    render(<BucketDetail bucket={bucket} />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    const bbbInput = screen.getByLabelText('Allocation for BBB')

    fireEvent.focus(aaaInput)
    fireEvent.change(aaaInput, { target: { value: '60' } })

    screen.getByTitle('AAA: 60.00%')
    screen.getByTitle('BBB: 50.00%')
    screen.getByText('Total: 110.00%')
    screen.getByText('Allocation must sum to 100%.')
    expect((bbbInput as HTMLInputElement).value).toBe('50.00')

    fireEvent.blur(aaaInput)
    expect((aaaInput as HTMLInputElement).value).toBe('60.00')
  })

  it('auto adjusts allocation back to 100% when requested', () => {
    const bucket = createBucket()

    render(<BucketDetail bucket={bucket} />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    fireEvent.focus(aaaInput)
    fireEvent.change(aaaInput, { target: { value: '60' } })
    fireEvent.blur(aaaInput)

    fireEvent.click(screen.getByRole('button', { name: 'AUTO ADJUST' }))

    screen.getByText('Total: 100.00%')
    screen.getByTitle('AAA: 54.55%')
    screen.getByTitle('BBB: 45.45%')
    expect(screen.queryByText('Allocation must sum to 100%.')).toBeNull()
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

  it('disables bucket me while allocation total is invalid', () => {
    const onBucketMe = vi.fn()
    render(<BucketDetail bucket={createBucket()} onBucketMe={onBucketMe} />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    fireEvent.focus(aaaInput)
    fireEvent.change(aaaInput, { target: { value: '60' } })

    const bucketMeButton = screen.getByRole('button', { name: 'BUCKET ME' })
    expect((bucketMeButton as HTMLButtonElement).disabled).toBe(true)
    screen.getByText('Allocation must total 100% before you can continue.')
  })

  it('renders full-width BUCKET ME button and confirms action in dialog', () => {
    const onBucketMe = vi.fn()
    render(<BucketDetail bucket={createBucket()} onBucketMe={onBucketMe} />)

    const bucketMeButton = screen.getByRole('button', { name: 'BUCKET ME' })
    expect((bucketMeButton as HTMLButtonElement).className).toContain('w-full')

    fireEvent.click(bucketMeButton)

    screen.getByRole('dialog')
    screen.getByText('This creates a new bucket with no funds.')
    screen.getByText(
      'You can then track its performance or choose to deploy funds into it.',
    )
    expect(screen.queryByRole('button', { name: 'CLOSE' })).toBeNull()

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
