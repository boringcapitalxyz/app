import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import boringLogoSvgRaw from '@assets/boringlogo-m.svg?raw'
import type { Resvg } from '@resvg/resvg-js'
import { truncateMiddle } from '@/shared/format'

type ResvgCtor = new (svg: string, options?: unknown) => Resvg

const nodeRequire = createRequire(import.meta.url)
const OG_FONT_FAMILY = 'Courier Prime'
const OG_FONT_FILE = 'CourierPrime-Regular.ttf'
let cachedResvg: ResvgCtor | null = null
type InlineSvg = { viewBox: string; inner: string }
let cachedBoringLogo: InlineSvg | null = null
let cachedOgFontPath: string | null | undefined
const cachedTokenIconDataUriByPath = new Map<string, string | null>()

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

function getOgFontPath(): string {
  if (cachedOgFontPath !== undefined) {
    if (!cachedOgFontPath) {
      throw new Error('Bundled OG font path could not be resolved')
    }
    return cachedOgFontPath
  }

  const candidates = [
    resolve(process.cwd(), 'assets', OG_FONT_FILE),
    resolve(process.cwd(), '.output', 'server', 'assets', OG_FONT_FILE),
  ]

  cachedOgFontPath =
    candidates.find((candidate) => existsSync(candidate)) ?? null
  if (!cachedOgFontPath) {
    throw new Error(
      `Bundled OG font file not found (checked: ${candidates.join(', ')})`,
    )
  }

  return cachedOgFontPath
}

function getBoringLogoInlineSvg(): InlineSvg {
  if (cachedBoringLogo) return cachedBoringLogo

  const parsed = parseInlineSvg(boringLogoSvgRaw)
  if (parsed) {
    cachedBoringLogo = parsed
    return parsed
  }

  // Fallback: keep OG rendering functional if the bundled asset cannot be parsed.
  cachedBoringLogo = {
    viewBox: '0 0 200 36',
    inner: `<rect x="0" y="0" width="200" height="36" fill="#FFFFFF" stroke="#000000" stroke-width="1" shape-rendering="crispEdges" />\n<text x="100" y="18" font-family="${OG_FONT_FAMILY}, monospace" font-size="14" fill="#000000" font-weight="700" text-anchor="middle" dominant-baseline="middle">The Boring Capital</text>`,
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
  icon?: string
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
const MAX_DESCRIPTION_LINES = 2
const MAX_PRIMARY_DONUT_TOKENS = 3

const DONUT_SEGMENT_COLORS = [
  'rgba(0, 0, 0, 0.10)',
  'rgba(0, 0, 0, 0.20)',
  'rgba(0, 0, 0, 0.30)',
  'rgba(0, 0, 0, 0.40)',
  'rgba(0, 0, 0, 0.50)',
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

function getMimeTypeFromPath(pathname: string): string | null {
  const ext = extname(pathname).toLowerCase()
  if (ext === '.svg') return 'image/svg+xml'
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return null
}

function resolveStaticAssetPath(assetPath: string): string | null {
  const trimmed = assetPath.trim()
  if (!trimmed.startsWith('/')) return null

  const relativePath = trimmed.replace(/^\/+/, '')
  const candidates = [
    resolve(process.cwd(), 'public', relativePath),
    resolve(process.cwd(), '.output', 'public', relativePath),
  ]

  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function getLocalIconDataUri(iconPath?: string): string | undefined {
  const trimmed = iconPath?.trim()
  if (!trimmed) return undefined

  if (trimmed.startsWith('data:')) return trimmed
  if (/^https?:\/\//i.test(trimmed)) return undefined

  const cached = cachedTokenIconDataUriByPath.get(trimmed)
  if (cached !== undefined) return cached ?? undefined

  const filePath = resolveStaticAssetPath(trimmed)
  if (!filePath) {
    cachedTokenIconDataUriByPath.set(trimmed, null)
    return undefined
  }

  const mime = getMimeTypeFromPath(filePath)
  if (!mime) {
    cachedTokenIconDataUriByPath.set(trimmed, null)
    return undefined
  }

  try {
    const bytes = readFileSync(filePath)
    const dataUri = `data:${mime};base64,${bytes.toString('base64')}`
    cachedTokenIconDataUriByPath.set(trimmed, dataUri)
    return dataUri
  } catch {
    cachedTokenIconDataUriByPath.set(trimmed, null)
    return undefined
  }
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

type SvgPoint = { x: number; y: number }

function formatSvgNumber(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(2)
}

function polarPoint(
  centerX: number,
  centerY: number,
  radius: number,
  degrees: number,
): SvgPoint {
  const radians = (degrees * Math.PI) / 180
  return {
    x: centerX + radius * Math.cos(radians),
    y: centerY + radius * Math.sin(radians),
  }
}

function normalizeSweepDegrees(startDeg: number, endDeg: number): number {
  const raw = (endDeg - startDeg) % 360
  if (raw < 0) return raw + 360
  return raw
}

function createDonutSlicePath(args: {
  centerX: number
  centerY: number
  outerRadius: number
  innerRadius: number
  startDeg: number
  endDeg: number
}): string {
  const sweep = normalizeSweepDegrees(args.startDeg, args.endDeg)
  if (sweep <= 0 || sweep >= 360) return ''

  const outerStart = polarPoint(
    args.centerX,
    args.centerY,
    args.outerRadius,
    args.startDeg,
  )
  const outerEnd = polarPoint(
    args.centerX,
    args.centerY,
    args.outerRadius,
    args.endDeg,
  )
  const innerStart = polarPoint(
    args.centerX,
    args.centerY,
    args.innerRadius,
    args.startDeg,
  )
  const innerEnd = polarPoint(
    args.centerX,
    args.centerY,
    args.innerRadius,
    args.endDeg,
  )

  const largeArcFlag = sweep > 180 ? 1 : 0

  return [
    `M ${formatSvgNumber(outerStart.x)} ${formatSvgNumber(outerStart.y)}`,
    `A ${formatSvgNumber(args.outerRadius)} ${formatSvgNumber(args.outerRadius)} 0 ${largeArcFlag} 1 ${formatSvgNumber(outerEnd.x)} ${formatSvgNumber(outerEnd.y)}`,
    `L ${formatSvgNumber(innerEnd.x)} ${formatSvgNumber(innerEnd.y)}`,
    `A ${formatSvgNumber(args.innerRadius)} ${formatSvgNumber(args.innerRadius)} 0 ${largeArcFlag} 0 ${formatSvgNumber(innerStart.x)} ${formatSvgNumber(innerStart.y)}`,
    'Z',
  ].join(' ')
}

function renderBucketOgSvg(args: BucketOgImageArgs): string {
  const bucketId = normalizeSpaces(args.bucketId)
  const name = normalizeSpaces(args.name) || 'Untitled bucket'
  const description = normalizeSpaces(args.description ?? '') || ''

  const titleLines = clampLines(wrapText(name, 15), MAX_TITLE_LINES, 15).map(
    escapeXml,
  )

  const descriptionLines = clampLines(
    wrapText(description, 46),
    MAX_DESCRIPTION_LINES,
    46,
  ).map(escapeXml)

  const components = args.components
    .map((c) => ({
      assetId: normalizeSpaces(c.assetId),
      symbol: normalizeSpaces(c.symbol || c.assetId) || 'TOKEN',
      weightBps: Math.max(0, Math.min(10_000, c.weightBps)),
      icon: getLocalIconDataUri(c.icon),
    }))
    .sort((a, b) => b.weightBps - a.weightBps)

  const componentCount = args.components.length
  const componentLabel = componentCount === 1 ? 'component' : 'components'
  const safeBucketPath = `/buckets/${bucketId || '…'}`
  const metaLine = escapeXml(
    `${truncateMiddle(safeBucketPath, 24)} | ${componentCount} ${componentLabel}`,
  )

  const brandName = 'The Boring Capital'
  const brandTagline = 'Make investing boring.'
  const brandFontSize = 18
  const brandTaglineFontSize = 16
  const brandCenterY = OG_HEIGHT - 46
  const brandLogo = getBoringLogoInlineSvg()
  const brandLogoSize = getViewBoxSize(brandLogo.viewBox) ?? {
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

  const titleX = 50
  const titleY = 86
  const titleFontSize = 74
  const titleLineHeight = 76
  const descFontSize = 28
  const descLineHeight = 34
  const descStartY = titleY + titleLineHeight * (titleLines.length - 1) + 54
  const metaY = descriptionLines.length
    ? descStartY + descLineHeight * (descriptionLines.length - 1) + 34
    : titleY + titleLineHeight * (titleLines.length - 1) + 44

  const donutCenterX = 590
  const donutCenterY = 378
  const donutOuterRadius = 176
  const donutInnerRadius = 96
  const donutStrokeColor = '#111111'

  type DonutComponent = {
    assetId: string
    symbol: string
    weightBps: number
    icon?: string
    isOthers?: boolean
  }

  const fallbackDonutComponent: DonutComponent = {
    assetId: 'none',
    symbol: 'N/A',
    weightBps: 10_000,
    icon: undefined as string | undefined,
  }

  const donutInput: Array<DonutComponent> = components.length
    ? components.map((component) => ({ ...component }))
    : [fallbackDonutComponent]
  const othersSymbolLabel = 'OTHERS'
  const donutComponents =
    donutInput.length <= MAX_PRIMARY_DONUT_TOKENS
      ? donutInput
      : [
          ...donutInput.slice(0, MAX_PRIMARY_DONUT_TOKENS),
          {
            assetId: 'others',
            symbol: othersSymbolLabel,
            weightBps: donutInput
              .slice(MAX_PRIMARY_DONUT_TOKENS)
              .reduce((sum, c) => sum + c.weightBps, 0),
            icon: undefined,
            isOthers: true,
          },
        ]

  const donutTotalWeight = donutComponents.reduce(
    (sum, c) => sum + c.weightBps,
    0,
  )
  const donutWeightBase =
    donutTotalWeight > 0 ? donutTotalWeight : donutComponents.length
  const firstWeight =
    donutTotalWeight > 0 ? (donutComponents[0]?.weightBps ?? 0) : 1
  const firstSweepDeg = (firstWeight / donutWeightBase) * 360
  // Anchor the primary slice midpoint to the left, matching the reference.
  const donutStartDeg = 180 - firstSweepDeg / 2

  let cursorDeg = donutStartDeg
  const donutSegments = donutComponents.map((component, index) => {
    const fallbackWeight = donutTotalWeight > 0 ? component.weightBps : 1
    const sweepDeg =
      index === donutComponents.length - 1
        ? donutStartDeg + 360 - cursorDeg
        : (fallbackWeight / donutWeightBase) * 360
    const startDeg = cursorDeg
    const endDeg = cursorDeg + sweepDeg
    cursorDeg = endDeg

    return {
      component,
      color: DONUT_SEGMENT_COLORS[index % DONUT_SEGMENT_COLORS.length],
      startDeg,
      endDeg,
      centerDeg: startDeg + sweepDeg / 2,
    }
  })

  const donutSlicesSvg =
    donutSegments.length === 1
      ? (() => {
          const ringRadius = (donutOuterRadius + donutInnerRadius) / 2
          const ringWidth = donutOuterRadius - donutInnerRadius
          return `<circle cx="${donutCenterX}" cy="${donutCenterY}" r="${ringRadius}" fill="none" stroke="${donutSegments[0].color}" stroke-width="${ringWidth}" />`
        })()
      : donutSegments
          .map((segment) => {
            const path = createDonutSlicePath({
              centerX: donutCenterX,
              centerY: donutCenterY,
              outerRadius: donutOuterRadius,
              innerRadius: donutInnerRadius,
              startDeg: segment.startDeg,
              endDeg: segment.endDeg,
            })

            if (!path) return ''
            return `<path d="${path}" fill="${segment.color}" stroke="${donutStrokeColor}" stroke-width="2" />`
          })
          .join('')

  const primaryLabelSegments = donutSegments
    .filter((segment) => !segment.component.isOthers)
    .slice(0, 2)
  const leftLabelComponent =
    primaryLabelSegments[0]?.component ?? fallbackDonutComponent
  const hasRightLabel = primaryLabelSegments.length > 1
  const rightLabelComponent = hasRightLabel
    ? (primaryLabelSegments[1]?.component ?? null)
    : null

  const leftPct = escapeXml(
    formatClampedBpsAsPctForOg(leftLabelComponent.weightBps),
  )
  const leftSymbol = escapeXml(
    truncateMiddle(leftLabelComponent.symbol.toUpperCase(), 8),
  )
  const rightPct = rightLabelComponent
    ? escapeXml(formatClampedBpsAsPctForOg(rightLabelComponent.weightBps))
    : ''
  const rightSymbol = rightLabelComponent
    ? escapeXml(truncateMiddle(rightLabelComponent.symbol.toUpperCase(), 8))
    : ''
  const leftLabelX = donutCenterX - donutOuterRadius - 54
  const rightLabelX = donutCenterX + donutOuterRadius + 64
  const leftSymbolBaselineY = donutCenterY + 48
  const rightSymbolBaselineY = donutCenterY + 10
  const mainLabelIconSize = 38
  const extraLabelIconSize = 24

  function renderSideIcon(iconArgs: {
    icon?: string
    x: number
    y: number
    size: number
  }): string {
    if (!iconArgs.icon) return ''
    const href = escapeXml(iconArgs.icon)
    return `<image x="${formatSvgNumber(iconArgs.x)}" y="${formatSvgNumber(iconArgs.y)}" width="${iconArgs.size}" height="${iconArgs.size}" href="${href}" preserveAspectRatio="xMidYMid meet" />`
  }

  const leftIconSvg = renderSideIcon({
    icon: leftLabelComponent.icon,
    x: leftLabelX - 126,
    y: leftSymbolBaselineY - 32,
    size: mainLabelIconSize,
  })
  const rightIconSvg = rightLabelComponent
    ? renderSideIcon({
        icon: rightLabelComponent.icon,
        x: rightLabelX - mainLabelIconSize - 10,
        y: rightSymbolBaselineY - 32,
        size: mainLabelIconSize,
      })
    : ''
  const extraLabelComponents = donutComponents.slice(2).filter((component) => {
    if (component.weightBps <= 0) return false
    return true
  })
  const rightExtraLabelsSvg = extraLabelComponents
    .map((component, index) => {
      const y = donutCenterY + 72 + index * 34
      const pct = escapeXml(formatClampedBpsAsPctForOg(component.weightBps))
      const symbol = escapeXml(
        component.isOthers
          ? truncateMiddle(component.symbol.toUpperCase(), 22)
          : truncateMiddle(component.symbol.toUpperCase(), 10),
      )
      const iconSvg = renderSideIcon({
        icon: component.icon,
        x: rightLabelX - extraLabelIconSize - 8,
        y: y - 20,
        size: extraLabelIconSize,
      })
      return `<text x="${rightLabelX}" y="${y}" font-family="${OG_FONT_FAMILY}, monospace" font-size="26" fill="#1A1A1A" text-anchor="start">${pct} ${symbol}</text>${iconSvg}`
    })
    .join('')

  const titleTspans = titleLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : titleLineHeight
      return `<tspan x="${titleX}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const descTspans = descriptionLines
    .map((line, idx) => {
      const dy = idx === 0 ? 0 : descLineHeight
      return `<tspan x="${titleX}" dy="${dy}">${line}</tspan>`
    })
    .join('')

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <defs>
    <linearGradient id="bgGreen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#184F3C" />
      <stop offset="100%" stop-color="#0D3026" />
    </linearGradient>
    <pattern id="bgNoise" width="12" height="12" patternUnits="userSpaceOnUse">
      <rect x="0" y="0" width="12" height="12" fill="none" />
      <circle cx="2" cy="3" r="1" fill="#FFFFFF" opacity="0.08" />
      <circle cx="9" cy="2" r="0.9" fill="#9BD8BF" opacity="0.08" />
      <circle cx="6" cy="9" r="1.2" fill="#FFFFFF" opacity="0.05" />
      <circle cx="11" cy="10" r="1" fill="#8BC9B0" opacity="0.06" />
      <circle cx="3" cy="11" r="0.8" fill="#FFFFFF" opacity="0.07" />
    </pattern>
  </defs>

  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#bgGreen)" />
  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#bgNoise)" />

  <rect x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" rx="20" ry="20" fill="#F7F7F6" />
  <circle cx="${OG_WIDTH + 10}" cy="4" r="196" fill="url(#bgGreen)" />
  <circle cx="${OG_WIDTH + 10}" cy="4" r="196" fill="url(#bgNoise)" />

  <!-- Title -->
  <text x="${titleX}" y="${titleY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="${titleFontSize}" font-weight="700" fill="#0F0F0F" text-anchor="start">
    ${titleTspans}
  </text>

  <!-- Description -->
  ${
    descriptionLines.length
      ? `<text x="${titleX}" y="${descStartY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="${descFontSize}" fill="#1B1B1B" text-anchor="start">
    ${descTspans}
  </text>`
      : ''
  }

  <!-- Meta -->
  <text x="${titleX}" y="${metaY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="20" fill="#222222" text-anchor="start">${metaLine}</text>

  <!-- Donut -->
  ${donutSlicesSvg}
  <circle cx="${donutCenterX}" cy="${donutCenterY}" r="${donutOuterRadius}" fill="none" stroke="${donutStrokeColor}" stroke-width="2" />
  <circle cx="${donutCenterX}" cy="${donutCenterY}" r="${donutInnerRadius}" fill="none" stroke="${donutStrokeColor}" stroke-width="2" />

  <!-- Side labels -->
  <text x="${leftLabelX}" y="${donutCenterY + 8}" font-family="${OG_FONT_FAMILY}, monospace" font-size="56" fill="#111111" text-anchor="end">${leftPct}</text>
  <text x="${leftLabelX}" y="${leftSymbolBaselineY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="44" fill="#111111" text-anchor="end">${leftSymbol}</text>
  ${leftIconSvg}
  ${
    hasRightLabel
      ? `<text x="${rightLabelX}" y="${donutCenterY - 30}" font-family="${OG_FONT_FAMILY}, monospace" font-size="56" fill="#111111" text-anchor="start">${rightPct}</text>
  <text x="${rightLabelX}" y="${rightSymbolBaselineY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="44" fill="#111111" text-anchor="start">${rightSymbol}</text>
  ${rightIconSvg}`
      : ''
  }
  ${rightExtraLabelsSvg}

  <!-- Brand -->
  <svg x="${brandLogoX}" y="${brandLogoY}" width="${brandLogoW}" height="${brandLogoH}" viewBox="${escapeXml(
    brandLogo.viewBox,
  )}" preserveAspectRatio="xMinYMid meet">
    ${brandLogo.inner}
  </svg>
  <text x="${brandTextX}" y="${brandCenterY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="${brandFontSize}" fill="#000000" font-weight="700" dominant-baseline="middle">${escapeXml(
    brandName,
  )}</text>
  <text x="${OG_WIDTH - 34}" y="${brandCenterY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="${brandTaglineFontSize}" fill="#2C2C2C" text-anchor="end" dominant-baseline="middle">${escapeXml(
    brandTagline,
  )}</text>

</svg>`

  return svg
}

export function renderBucketOgPng(args: BucketOgImageArgs): Uint8Array {
  const svg = renderBucketOgSvg(args)
  const ogFontPath = getOgFontPath()

  const Resvg = getResvgCtor()
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: {
      loadSystemFonts: false,
      fontFiles: [ogFontPath],
      defaultFontFamily: OG_FONT_FAMILY,
      monospaceFamily: OG_FONT_FAMILY,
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
