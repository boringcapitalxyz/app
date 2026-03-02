import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { TokenAmount } from './TokenAmount'

describe('TokenAmount', () => {
  it('renders a plain formatted value', () => {
    render(<TokenAmount value="0.12315231289" totalLength={5} />)

    expect(screen.getByText('0.12315')).toBeTruthy()
  })

  it('renders a compact value', () => {
    render(<TokenAmount value="11231440.15123" totalLength={5} />)

    expect(screen.getByText('11.231M')).toBeTruthy()
  })

  it('renders tiny notation with subscript', () => {
    render(<TokenAmount value="0.0000000123151" totalLength={5} />)

    screen.getByText('0.0')
    screen.getByText('12315')
    expect(screen.getByText('7', { selector: 'sub' })).toBeTruthy()
  })

  it('renders fallback for invalid values', () => {
    render(<TokenAmount value={undefined} fallback="-" />)

    expect(screen.getByText('-')).toBeTruthy()
  })

  it('preserves non-numeric string values', () => {
    render(<TokenAmount value="ALL" totalLength={5} />)

    expect(screen.getByText('ALL')).toBeTruthy()
  })
})
