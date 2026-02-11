import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import type { Resvg } from '@resvg/resvg-js'
import { truncateMiddle } from '@/shared/format'

type ResvgCtor = new (svg: string, options?: unknown) => Resvg

const nodeRequire = createRequire(import.meta.url)
let cachedResvg: ResvgCtor | null = null
type InlineSvg = { viewBox: string; inner: string }
let cachedBoringLogo: InlineSvg | null = null

function getResvgCtor(): ResvgCtor {
  if (cachedResvg) return cachedResvg
  const mod = nodeRequire('@resvg/resvg-js') as { Resvg: ResvgCtor }
  cachedResvg = mod.Resvg
  return cachedResvg
}

function stripSvgPreamble(value: string): string {
  return value
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
}

function parseInlineSvg(value: string): InlineSvg | null {
  const cleaned = stripSvgPreamble(value).trim()
  const svgMatch = cleaned.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/i)
  if (!svgMatch) return null

  const viewBoxMatch = cleaned.match(/viewBox\s*=\s*"([^"]+)"/i)
  const viewBox = viewBoxMatch?.[1]?.trim()
  if (!viewBox) return null

  return { viewBox, inner: svgMatch[1] }
}

function tryReadTextFile(pathOrUrl: URL | string): string | null {
  try {
    return readFileSync(pathOrUrl, 'utf8')
  } catch {
    return null
  }
}

function getBoringLogoInlineSvg(): InlineSvg {
  if (cachedBoringLogo) return cachedBoringLogo

  const candidates: Array<URL | string> = [
    new URL('../../../../assets/boringlogo-m.svg', import.meta.url),
    'assets/boringlogo-m.svg',
    `${process.cwd()}/assets/boringlogo-m.svg`,
  ]

  for (const candidate of candidates) {
    const raw = tryReadTextFile(candidate)
    if (!raw) continue
    const parsed = parseInlineSvg(raw)
    if (!parsed) continue
    cachedBoringLogo = parsed
    return parsed
  }

  // Fallback: keep OG rendering functional if the asset can't be read.
  cachedBoringLogo = {
    viewBox: '0 0 200 36',
    inner: `<rect x="0" y="0" width="200" height="36" fill="#FFFFFF" stroke="#000000" stroke-width="1" shape-rendering="crispEdges" />\n<text x="100" y="18" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="14" fill="#000000" font-weight="700" text-anchor="middle" dominant-baseline="middle">The Boring Capital</text>`,
  }
  return cachedBoringLogo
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

export type BucketOgComponent = {
  assetId: string
  symbol: string
  weightBps: number
}

export type BucketOgImageArgs = {
  bucketId: string
  name: string
  description?: string | null
  components: Array<BucketOgComponent>
}

const OG_WIDTH = 1200
const OG_HEIGHT = 630

const MAX_TITLE_LINES = 2
const MAX_DESCRIPTION_LINES = 3
const MAX_COMPONENT_LINES = 7

const ACCENT_COLORS = [
  '#00D4FF', // cyan
  '#00FF66', // lime
  '#FF2D55', // magenta
  '#FFB800', // amber
  '#8B5CF6', // violet
] as const

const FALLBACK_OG_WIDTH = 1200
const FALLBACK_OG_HEIGHT = 630
const FALLBACK_BG_RGB = [255, 255, 255] as const
const FALLBACK_FG_RGB = [0, 0, 0] as const

let cachedFallbackOgPng: Uint8Array | null = null

let cachedCrc32Table: Uint32Array | null = null

function getCrc32Table(): Uint32Array {
  if (cachedCrc32Table) return cachedCrc32Table

  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }

  cachedCrc32Table = table
  return table
}

function crc32(data: Uint8Array): number {
  const table = getCrc32Table()
  let crc = 0xffffffff

  for (const byte of data) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }

  return (crc ^ 0xffffffff) >>> 0
}

function writeU32BE(value: number): Uint8Array {
  const out = new Uint8Array(4)
  out[0] = (value >>> 24) & 0xff
  out[1] = (value >>> 16) & 0xff
  out[2] = (value >>> 8) & 0xff
  out[3] = value & 0xff
  return out
}

function concatBytes(parts: Array<Uint8Array>): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const crcInput = concatBytes([typeBytes, data])
  const crc = writeU32BE(crc32(crcInput))

  return concatBytes([writeU32BE(data.length), typeBytes, data, crc])
}

function generateSolidPng(args: {
  width: number
  height: number
  bgRgb: readonly [number, number, number]
  borderRgb: readonly [number, number, number]
}): Uint8Array {
  const width = Math.max(1, Math.floor(args.width))
  const height = Math.max(1, Math.floor(args.height))
  const bytesPerPixel = 3
  const stride = 1 + width * bytesPerPixel // 1 filter byte per row
  const raw = new Uint8Array(stride * height)

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride
    raw[rowStart] = 0 // filter type: None

    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * bytesPerPixel
      const isBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1
      const color = isBorder ? args.borderRgb : args.bgRgb
      raw[idx] = color[0]
      raw[idx + 1] = color[1]
      raw[idx + 2] = color[2]
    }
  }

  const ihdr = new Uint8Array(13)
  ihdr.set(writeU32BE(width), 0)
  ihdr.set(writeU32BE(height), 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor (RGB)
  ihdr[10] = 0 // compression method
  ihdr[11] = 0 // filter method
  ihdr[12] = 0 // interlace method

  const idat = new Uint8Array(deflateSync(raw))
  const signature = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])

  return concatBytes([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ])
}

function normalizeSpaces(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) {
      out += ' '
      continue
    }
    out += value[i]
  }

  return out.replace(/\s+/g, ' ').trim()
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function fnv1a32(value: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = (hash * 0x01000193) >>> 0
  }
  return hash >>> 0
}

function pickAccentColor(bucketId: string): string {
  const idx = fnv1a32(bucketId) % ACCENT_COLORS.length
  return ACCENT_COLORS[idx]
}

function formatClampedBpsAsPctForOg(weightBps: number): string {
  const clamped = Math.max(0, Math.min(10_000, weightBps))
  const exactPct = clamped / 100

  if (clamped % 100 === 0) {
    return `${exactPct.toFixed(0)}%`
  }

  const roundedToTenth = Math.round(exactPct * 10) / 10
  const formatted = Number.isInteger(roundedToTenth)
    ? roundedToTenth.toFixed(0)
    : roundedToTenth.toFixed(1)
  return `${formatted}%`
}

function wrapText(value: string, maxChars: number): Array<string> {
  const text = normalizeSpaces(value)
  if (!text) return []

  const words = text.split(' ')
  const lines: Array<string> = []
  let current = ''

  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (next.length <= maxChars) {
      current = next
      continue
    }

    if (current) {
      lines.push(current)
      current = word
      continue
    }

    // A single very long word; hard-break it.
    lines.push(word.slice(0, maxChars))
    current = word.slice(maxChars)
  }

  if (current) lines.push(current)
  return lines
}

function clampLines(
  lines: Array<string>,
  maxLines: number,
  maxCharsLastLine: number,
): Array<string> {
  if (lines.length <= maxLines) return lines
  const out = lines.slice(0, maxLines)
  const last = out[out.length - 1] ?? ''
  const suffix = '…'
  const truncated =
    last.length > maxCharsLastLine
      ? last.slice(0, Math.max(0, maxCharsLastLine - suffix.length)) + suffix
      : last + suffix
  out[out.length - 1] = truncated
  return out
}

function renderBucketOgSvg(args: BucketOgImageArgs): string {
  const bucketId = normalizeSpaces(args.bucketId)
  const name = normalizeSpaces(args.name) || 'Untitled bucket'
  const description = normalizeSpaces(args.description ?? '') || ''

  const accent = pickAccentColor(bucketId || name)

  const titleLines = clampLines(wrapText(name, 28), MAX_TITLE_LINES, 28).map(
    escapeXml,
  )

  const descriptionLines = clampLines(
    wrapText(description, 70),
    MAX_DESCRIPTION_LINES,
    70,
  ).map(escapeXml)

  const components = args.components
    .map((c) => ({
      assetId: normalizeSpaces(c.assetId),
      symbol: normalizeSpaces(c.symbol || c.assetId) || 'TOKEN',
      weightBps: Math.max(0, Math.min(10_000, c.weightBps)),
    }))
    .sort((a, b) => b.weightBps - a.weightBps)

  // Social previews can crop/overlay UI at the edges; keep primary content inside
  // a generous safe-area inset. (See tmp/bucket/iteration_* GUIDELINE.md)
  const frame = 32
  const pad = 80
  const strokeW = 1
  const centerX = OG_WIDTH / 2
  const innerW = OG_WIDTH - pad * 2
  const headerY = pad + 20
  const titleFontSize = 52
  const titleLineHeight = 58
  const descFontSize = 28
  const descLineHeight = 34
  const descStartY = headerY + titleLineHeight * titleLines.length + 10

  const afterTitleY = headerY + titleLineHeight * (titleLines.length - 1)
  const afterDescY =
    descriptionLines.length > 0
      ? descStartY + descLineHeight * (descriptionLines.length - 1)
      : afterTitleY

  const componentCount = args.components.length
  const componentLabel = componentCount === 1 ? 'component' : 'components'
  const safeBucketPath = `/buckets/${bucketId || '…'}`
  const metaLine = escapeXml(
    `${truncateMiddle(safeBucketPath, 24)} | ${componentCount} ${componentLabel}`,
  )
  const metaY = afterDescY + 46

  const headerPanelX = pad
  const headerPanelY = frame + 14
  const headerPanelW = innerW
  const headerPanelBottom = metaY + 30
  const headerPanelH = Math.max(0, headerPanelBottom - headerPanelY)

  const compHeaderY = Math.max(metaY + 52, 240)
  const rowH = 52
  const barX = pad + 240
  const barW = OG_WIDTH - pad - barX
  const barH = 18

  const logoOuter = 36
  const logoInset = 3
  const logoInner = logoOuter - logoInset * 2
  const logoX = headerPanelX + headerPanelW - 14 - logoOuter
  const logoY = headerPanelY + 14

  const compLabelW = 260
  const compLabelX = Math.round(centerX - compLabelW / 2)

  const brandName = 'The Boring Capital'
  const brandTagline = 'Make investing boring.'
  const brandFontSize = 18
  const brandTaglineFontSize = 16
  const brandCenterY = OG_HEIGHT - pad - 14
  const brandLogo = getBoringLogoInlineSvg()
  const brandLogoSize = getViewBoxSize(brandLogo.viewBox) ?? {
    width: 1715,
    height: 581,
  }
  const brandLogoH = 28
  const brandLogoW = Math.round(
    (brandLogoSize.width / brandLogoSize.height) * brandLogoH,
  )
  const brandLogoX = pad
  const brandLogoY = Math.round(brandCenterY - brandLogoH / 2)
  const brandTextX = brandLogoX + brandLogoW + 16

  const titleTspans = titleLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : titleLineHeight
      return `<tspan x="${centerX}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const descTspans = descriptionLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : descLineHeight
      return `<tspan x="${centerX}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const rowsStartY = compHeaderY + 74
  // Reserve space for a small brand line in the safe area (see iteration_5).
  const maxBaselineY = brandCenterY - 30
  const maxRowsFit =
    rowsStartY > maxBaselineY
      ? 0
      : Math.floor((maxBaselineY - rowsStartY) / rowH) + 1

  const visibleComponents = components.slice(
    0,
    Math.max(0, Math.min(MAX_COMPONENT_LINES, maxRowsFit)),
  )

  const compRows = visibleComponents
    .map((c, idx) => {
      const y = rowsStartY + idx * rowH
      const pct = escapeXml(formatClampedBpsAsPctForOg(c.weightBps))
      const symbol = escapeXml(truncateMiddle(c.symbol.toUpperCase(), 10))
      const fillW = Math.round((c.weightBps / 10_000) * barW)
      const barY = y - 16

      return `
        <text x="${pad}" y="${y}" font-size="24" fill="#000000" font-weight="700">${symbol}</text>
        <text x="${pad + 120}" y="${y}" font-size="22" fill="#333333">${pct}</text>
        <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" fill="#F2F2F2" stroke="#000000" stroke-width="${strokeW}" shape-rendering="crispEdges" />
        <rect x="${barX}" y="${barY}" width="${Math.max(
          0,
          Math.min(barW, fillW),
        )}" height="${barH}" fill="${accent}" shape-rendering="crispEdges" />
      `
    })
    .join('')

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="#FFFFFF" />
  <rect x="${frame}" y="${frame}" width="${OG_WIDTH - frame * 2}" height="${OG_HEIGHT - frame * 2}" fill="none" stroke="#000000" stroke-width="${strokeW}" shape-rendering="crispEdges" />

  <!-- Header panel -->
  <rect x="${headerPanelX}" y="${headerPanelY}" width="${headerPanelW}" height="${headerPanelH}" fill="#FFFFFF" stroke="#000000" stroke-width="${strokeW}" shape-rendering="crispEdges" />

  <!-- Logo -->
  <rect x="${logoX}" y="${logoY}" width="${logoOuter}" height="${logoOuter}" fill="#FFFFFF" stroke="#000000" stroke-width="${strokeW}" shape-rendering="crispEdges" />
  <rect x="${logoX + logoInset}" y="${logoY + logoInset}" width="${logoInner}" height="${logoInner}" fill="${accent}" shape-rendering="crispEdges" />
  <text x="${logoX + logoOuter / 2}" y="${logoY + logoOuter / 2}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#000000" font-weight="700" text-anchor="middle" dominant-baseline="middle">B</text>

  <!-- Title -->
  <text x="${centerX}" y="${headerY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${titleFontSize}" font-weight="700" fill="#000000" text-anchor="middle">
    ${titleTspans}
  </text>

  <!-- Description -->
  ${
    descriptionLines.length
      ? `<text x="${centerX}" y="${descStartY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${descFontSize}" fill="#333333" text-anchor="middle">
    ${descTspans}
  </text>`
      : ''
  }

  <!-- Meta -->
  <text x="${centerX}" y="${metaY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="20" fill="#444444" text-anchor="middle">${metaLine}</text>

  <!-- Components -->
  <rect x="${pad}" y="${compHeaderY}" width="${innerW}" height="1" fill="#000000" opacity="0.25" shape-rendering="crispEdges" />
  <rect x="${compLabelX}" y="${compHeaderY + 18}" width="${compLabelW}" height="30" fill="#000000" shape-rendering="crispEdges" />
  <text x="${centerX}" y="${compHeaderY + 40}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#FFFFFF" font-weight="700" text-anchor="middle">COMPOSITION</text>
  <rect x="${compLabelX + compLabelW - 20}" y="${compHeaderY + 26}" width="14" height="14" fill="${accent}" shape-rendering="crispEdges" />

  ${compRows}

  <!-- Brand -->
  <svg x="${brandLogoX}" y="${brandLogoY}" width="${brandLogoW}" height="${brandLogoH}" viewBox="${escapeXml(
    brandLogo.viewBox,
  )}" preserveAspectRatio="xMinYMid meet">
    ${brandLogo.inner}
  </svg>
  <text x="${brandTextX}" y="${brandCenterY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${brandFontSize}" fill="#000000" font-weight="700" dominant-baseline="middle">${escapeXml(
    brandName,
  )}</text>
  <text x="${OG_WIDTH - pad}" y="${brandCenterY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${brandTaglineFontSize}" fill="#666666" text-anchor="end" dominant-baseline="middle">${escapeXml(
    brandTagline,
  )}</text>

</svg>`

  return svg
}

export function renderBucketOgPng(args: BucketOgImageArgs): Uint8Array {
  const svg = renderBucketOgSvg(args)

  const Resvg = getResvgCtor()
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'Liberation Mono',
      monospaceFamily: 'Liberation Mono',
    },
    textRendering: 1,
    shapeRendering: 1,
  })

  return resvg.render().asPng()
}

export function renderBucketOgFallbackPng(): Uint8Array {
  if (cachedFallbackOgPng) return cachedFallbackOgPng

  cachedFallbackOgPng = generateSolidPng({
    width: FALLBACK_OG_WIDTH,
    height: FALLBACK_OG_HEIGHT,
    bgRgb: FALLBACK_BG_RGB,
    borderRgb: FALLBACK_FG_RGB,
  })

  return cachedFallbackOgPng
}
