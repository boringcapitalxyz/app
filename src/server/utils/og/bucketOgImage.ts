import { createRequire } from 'node:module'
import type { Resvg } from '@resvg/resvg-js'

type ResvgCtor = new (svg: string, options?: unknown) => Resvg

const nodeRequire = createRequire(import.meta.url)
let cachedResvg: ResvgCtor | null = null

function getResvgCtor(): ResvgCtor {
  if (cachedResvg) return cachedResvg
  const mod = nodeRequire('@resvg/resvg-js') as { Resvg: ResvgCtor }
  cachedResvg = mod.Resvg
  return cachedResvg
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

function truncateMiddle(value: string, maxChars: number): string {
  const text = normalizeSpaces(value)
  if (text.length <= maxChars) return text
  if (maxChars <= 1) return '…'
  const keepLeft = Math.ceil((maxChars - 1) / 2)
  const keepRight = Math.floor((maxChars - 1) / 2)
  return `${text.slice(0, keepLeft)}…${text.slice(text.length - keepRight)}`
}

function formatPercent(weightBps: number): string {
  const pct = Math.max(0, Math.min(100, weightBps / 100))
  const digits = pct >= 10 ? 1 : 2
  return `${pct.toFixed(digits)}%`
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
    .slice(0, MAX_COMPONENT_LINES)

  const pad = 48
  const innerW = OG_WIDTH - pad * 2
  const headerY = 84
  const titleFontSize = 52
  const titleLineHeight = 58
  const descFontSize = 24
  const descLineHeight = 30
  const descStartY = headerY + titleLineHeight * titleLines.length + 10

  const compHeaderY = Math.max(
    descStartY + descLineHeight * descriptionLines.length + 34,
    240,
  )
  const rowH = 52
  const barX = pad + 300
  const barW = OG_WIDTH - pad - barX - 48
  const barH = 18

  const infoBoxW = 340
  const infoBoxH = 112
  const infoBoxX = OG_WIDTH - pad - infoBoxW
  const infoBoxY = pad

  const safeBucketPath = `/buckets/${bucketId || '…'}`
  const idLine = escapeXml(truncateMiddle(safeBucketPath, 30))

  const titleTspans = titleLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : titleLineHeight
      return `<tspan x="${pad}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const descTspans = descriptionLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : descLineHeight
      return `<tspan x="${pad}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const compRows = components
    .map((c, idx) => {
      const y = compHeaderY + 56 + idx * rowH
      const pct = escapeXml(formatPercent(c.weightBps))
      const symbol = escapeXml(truncateMiddle(c.symbol.toUpperCase(), 10))
      const asset = escapeXml(truncateMiddle(c.assetId, 32))
      const fillW = Math.round((c.weightBps / 10_000) * barW)
      const barY = y - 16

      return `
        <text x="${pad}" y="${y}" font-size="22" fill="#000000" font-weight="700">${symbol}</text>
        <text x="${pad + 120}" y="${y}" font-size="20" fill="#666666">${pct}</text>
        <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" fill="#F2F2F2" stroke="#000000" stroke-width="2" shape-rendering="crispEdges" />
        <rect x="${barX}" y="${barY}" width="${Math.max(
          0,
          Math.min(barW, fillW),
        )}" height="${barH}" fill="${accent}" shape-rendering="crispEdges" />
        <text x="${barX + barW + 16}" y="${y}" font-size="18" fill="#666666">${asset}</text>
      `
    })
    .join('')

  const componentCount = args.components.length
  const componentCountLine = escapeXml(
    `components: ${componentCount.toString().padStart(2, '0')}`,
  )

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <defs>
    <pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1" fill="#000000" opacity="0.08" />
    </pattern>
  </defs>

  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="#FFFFFF" />
  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#dots)" />
  <rect x="24" y="24" width="${OG_WIDTH - 48}" height="${OG_HEIGHT - 48}" fill="none" stroke="#000000" stroke-width="2" shape-rendering="crispEdges" />

  <!-- Title -->
  <text x="${pad}" y="${headerY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${titleFontSize}" font-weight="700" fill="#000000">
    ${titleTspans}
  </text>

  <!-- Description -->
  ${
    descriptionLines.length
      ? `<text x="${pad}" y="${descStartY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="${descFontSize}" fill="#666666">
    ${descTspans}
  </text>`
      : ''
  }

  <!-- Info box -->
  <rect x="${infoBoxX}" y="${infoBoxY}" width="${infoBoxW}" height="${infoBoxH}" fill="#FFFFFF" stroke="#000000" stroke-width="2" shape-rendering="crispEdges" />
  <rect x="${infoBoxX}" y="${infoBoxY}" width="${infoBoxW}" height="34" fill="#000000" shape-rendering="crispEdges" />
  <text x="${infoBoxX + 14}" y="${infoBoxY + 24}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#FFFFFF" font-weight="700">SHARE CARD</text>
  <rect x="${infoBoxX + infoBoxW - 22}" y="${infoBoxY + 10}" width="12" height="14" fill="${accent}" shape-rendering="crispEdges" />
  <text x="${infoBoxX + 14}" y="${infoBoxY + 62}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#000000">${idLine}</text>
  <text x="${infoBoxX + 14}" y="${infoBoxY + 88}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#666666">${componentCountLine}</text>

  <!-- Components -->
  <rect x="${pad}" y="${compHeaderY}" width="${innerW}" height="2" fill="#000000" opacity="0.25" shape-rendering="crispEdges" />
  <rect x="${pad}" y="${compHeaderY + 18}" width="220" height="30" fill="#000000" shape-rendering="crispEdges" />
  <text x="${pad + 14}" y="${compHeaderY + 40}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#FFFFFF" font-weight="700">COMPOSITION</text>
  <rect x="${pad + 228}" y="${compHeaderY + 26}" width="14" height="14" fill="${accent}" shape-rendering="crispEdges" />

  ${compRows}

  <!-- Footer -->
  <rect x="${pad}" y="${OG_HEIGHT - pad - 30}" width="${innerW}" height="2" fill="#000000" opacity="0.18" shape-rendering="crispEdges" />
  <text x="${pad}" y="${OG_HEIGHT - pad - 8}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, Courier New, monospace" font-size="18" fill="#666666">Crypto Bucket Builder — make investing boring.</text>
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
