import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'

import type { InvestmentAssetPerformanceRow } from './investmentPerformance'

function buildAssetRow(): InvestmentAssetPerformanceRow {
  return {
    assetId: 'asset-1',
    symbol: 'AAA',
    icon: null,
    amountDisplay: '1.00',
    openPrice: 100,
    closePrice: 110,
    absoluteChange: 10,
    relativeChange: 0.1,
    investmentWeightBps: 10_000,
  }
}

describe('InvestmentAssetBreakdownTable', () => {
  it('shows Now as the row close header when investment is running', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[buildAssetRow()]}
        headerOpenPrice={100}
        headerClosePrice={110}
        headerCloseLabel="NOW"
      />,
    )

    expect(screen.getByText('Now')).toBeTruthy()
  })

  it('shows Close as the row close header when investment is closed', () => {
    render(
      <InvestmentAssetBreakdownTable
        bucketName="Left Curve"
        relativeChange={0.1}
        assetRows={[buildAssetRow()]}
        headerOpenPrice={100}
        headerClosePrice={110}
        headerCloseLabel="CLOSE"
      />,
    )

    expect(screen.getByText('Close')).toBeTruthy()
  })
})
