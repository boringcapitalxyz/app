import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BasketDetail } from './BasketDetail'
import type { Basket } from '@/shared/domain/types'

describe('BasketDetail', () => {
  it('updates bar + other weights when typing allocation', () => {
    const basket: Basket = {
      id: 'basket-1',
      name: 'Test Basket',
      description: 'Test',
      riskTag: 'LOW',
      benchmarkIds: [],
      components: [
        { assetId: 'a', weightBps: 5000, token: { symbol: 'AAA' } },
        { assetId: 'b', weightBps: 5000, token: { symbol: 'BBB' } },
      ],
    }

    render(<BasketDetail basket={basket} />)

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
})
