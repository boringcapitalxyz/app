export type OgInlineSvg = {
  viewBox: string
  inner: string
}

export type BucketCornerShellArgs = {
  width: number
  height: number
  idPrefix: string
  fontFamily: string
  brandLogo: OgInlineSvg
  brandName?: string
  brandTagline?: string
}

export type BucketCornerShellSvg = {
  baseSvg: string
  brandOverlaySvg: string
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function normalizeIdPart(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
  return cleaned.length > 0 ? cleaned : 'og'
}

function getViewBoxSize(
  viewBox: string,
): { width: number; height: number } | null {
  const parts = viewBox
    .trim()
    .split(/[ ,]+/)
    .filter(Boolean)
    .map((part) => Number(part))
  if (parts.length !== 4) return null

  const width = parts[2]
  const height = parts[3]
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  if (width <= 0 || height <= 0) return null

  return { width, height }
}

export function renderBucketCornerShellSvg(
  args: BucketCornerShellArgs,
): BucketCornerShellSvg {
  const idPrefix = normalizeIdPart(args.idPrefix)
  const gradientId = `${idPrefix}-bg-green`
  const noiseId = `${idPrefix}-bg-noise`

  const brandName = args.brandName ?? 'The Boring Capital'
  const brandTagline = args.brandTagline ?? 'Make investing boring.'
  const brandCenterY = args.height - 46

  const brandLogoSize = getViewBoxSize(args.brandLogo.viewBox) ?? {
    width: 1715,
    height: 581,
  }
  const brandLogoH = 26
  const brandLogoW = Math.round(
    (brandLogoSize.width / brandLogoSize.height) * brandLogoH,
  )
  const brandLogoX = 34
  const brandLogoY = Math.round(brandCenterY - brandLogoH / 2)
  const brandTextX = brandLogoX + brandLogoW + 14

  return {
    baseSvg: `<defs>
    <linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#184F3C" />
      <stop offset="100%" stop-color="#0D3026" />
    </linearGradient>
    <pattern id="${noiseId}" width="12" height="12" patternUnits="userSpaceOnUse">
      <rect x="0" y="0" width="12" height="12" fill="none" />
      <circle cx="2" cy="3" r="1" fill="#FFFFFF" opacity="0.08" />
      <circle cx="9" cy="2" r="0.9" fill="#9BD8BF" opacity="0.08" />
      <circle cx="6" cy="9" r="1.2" fill="#FFFFFF" opacity="0.05" />
      <circle cx="11" cy="10" r="1" fill="#8BC9B0" opacity="0.06" />
      <circle cx="3" cy="11" r="0.8" fill="#FFFFFF" opacity="0.07" />
    </pattern>
  </defs>

  <rect x="0" y="0" width="${args.width}" height="${args.height}" fill="url(#${gradientId})" />
  <rect x="0" y="0" width="${args.width}" height="${args.height}" fill="url(#${noiseId})" />

  <rect x="0" y="0" width="${args.width}" height="${args.height}" rx="20" ry="20" fill="#F7F7F6" />
  <circle cx="${args.width + 10}" cy="4" r="196" fill="url(#${gradientId})" />
  <circle cx="${args.width + 10}" cy="4" r="196" fill="url(#${noiseId})" />`,
    brandOverlaySvg: `<svg x="${brandLogoX}" y="${brandLogoY}" width="${brandLogoW}" height="${brandLogoH}" viewBox="${escapeXml(
      args.brandLogo.viewBox,
    )}" preserveAspectRatio="xMinYMid meet">
    ${args.brandLogo.inner}
  </svg>
  <text x="${brandTextX}" y="${brandCenterY}" font-family="${args.fontFamily}, monospace" font-size="18" fill="#000000" font-weight="700" dominant-baseline="middle">${escapeXml(
    brandName,
  )}</text>
  <text x="${args.width - 34}" y="${brandCenterY}" font-family="${args.fontFamily}, monospace" font-size="16" fill="#2C2C2C" text-anchor="end" dominant-baseline="middle">${escapeXml(
    brandTagline,
  )}</text>`,
  }
}
