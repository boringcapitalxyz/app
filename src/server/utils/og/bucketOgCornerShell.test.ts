import { describe, expect, it } from 'vitest'

import { renderBucketCornerShellSvg } from './bucketOgCornerShell'

const TEST_LOGO = {
  viewBox: '0 0 200 36',
  inner:
    '<rect x="0" y="0" width="200" height="36" fill="#fff" stroke="#000" stroke-width="1" />',
}

describe('bucketOgCornerShell', () => {
  it('renders namespaced base shell with top-right corner accent', () => {
    const shell = renderBucketCornerShellSvg({
      width: 1200,
      height: 630,
      idPrefix: 'investment-og',
      fontFamily: 'Courier Prime',
      brandLogo: TEST_LOGO,
    })

    expect(shell.baseSvg).toContain(
      'linearGradient id="investment-og-bg-green"',
    )
    expect(shell.baseSvg).toContain('pattern id="investment-og-bg-noise"')
    expect(shell.baseSvg).toContain('<circle cx="1210" cy="4" r="196"')
  })

  it('renders brand overlay in left-bottom and right-bottom corners', () => {
    const shell = renderBucketCornerShellSvg({
      width: 1200,
      height: 630,
      idPrefix: 'bucket-og',
      fontFamily: 'Courier Prime',
      brandLogo: TEST_LOGO,
    })

    expect(shell.brandOverlaySvg).toContain('x="34"')
    expect(shell.brandOverlaySvg).toContain('The Boring Capital')
    expect(shell.brandOverlaySvg).toContain('Make investing boring.')
    expect(shell.brandOverlaySvg).toContain('x="1166"')
  })
})
