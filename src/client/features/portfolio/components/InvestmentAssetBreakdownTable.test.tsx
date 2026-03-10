import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'

import type { InvestmentAssetPerformanceRow } from '../lib/investmentPerformance'

function buildAssetRow(): InvestmentAssetPerformanceRow {
  return {
    assetId: 'asset-1',
    symbol: 'AAA',
    icon: null,
    amountDisplay: '1.00',
    openValueUsd: 100,
    closeValueUsd: 110,
    absoluteChange: 10,
    relativeChange: 0.1,
    investmentWeightBps: 10_000,
    valueSource: 'quote',
  }
}

describe('InvestmentAssetBreakdownTable', () => {
  it('shows Now as the row close header when investment is running', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[buildAssetRow()]}
        headerCloseLabel="NOW"
      />,
    )

    expect(screen.getByText('Now')).toBeTruthy()
    expect(screen.getByText('$100.00')).toBeTruthy()
    expect(screen.getByText('$110.00')).toBeTruthy()
  })

  it('shows Close as the row close header when investment is closed', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[buildAssetRow()]}
        headerCloseLabel="CLOSE"
      />,
    )

    expect(screen.getByText('Close')).toBeTruthy()
  })

  it('shows fallback values when amount cannot be parsed', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[
          {
            ...buildAssetRow(),
            amountDisplay: null,
            openValueUsd: null,
            closeValueUsd: null,
            absoluteChange: null,
            relativeChange: null,
            valueSource: null,
          },
        ]}
        headerCloseLabel="NOW"
      />,
    )

    const fallbackCells = screen.getAllByText('-')
    expect(fallbackCells.length).toBeGreaterThanOrEqual(3)
  })

  it('marks mark-price fallback rows as estimates', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[
          {
            ...buildAssetRow(),
            symbol: 'BTC',
            closeValueUsd: 5.06,
            absoluteChange: 0.06,
            relativeChange: 0.012,
            valueSource: 'mark',
          },
        ]}
        headerCloseLabel="NOW"
      />,
    )

    expect(screen.getByText('EST')).toBeTruthy()
    expect(screen.getByText('$5.06')).toBeTruthy()
  })
})
