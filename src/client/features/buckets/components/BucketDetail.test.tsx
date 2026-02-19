import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BucketDetail } from './BucketDetail'
import type { Bucket } from '@/shared/domain/types'

describe('BucketDetail', () => {
  it('updates bar + other weights when typing allocation', () => {
    const bucket: Bucket = {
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
    const bucket: Bucket = {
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

    render(<BucketDetail bucket={bucket} readOnly />)

    const aaaInput = screen.getByLabelText('Allocation for AAA')
    fireEvent.change(aaaInput, { target: { value: '60' } })

    screen.getByTitle('AAA: 50.00%')
    expect((aaaInput as HTMLInputElement).value).toBe('50.00')
    expect((aaaInput as HTMLInputElement).disabled).toBe(true)
  })
})
