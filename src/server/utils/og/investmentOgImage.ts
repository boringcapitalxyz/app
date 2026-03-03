import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import boringLogoSvgRaw from '@assets/boringlogo-m.svg?raw'
import { renderBucketCornerShellSvg } from './bucketOgCornerShell'
import type { Resvg } from '@resvg/resvg-js'
import { formatUtcYMD, truncateMiddle } from '@/shared/format'

type ResvgCtor = new (svg: string, options?: unknown) => Resvg
type InlineSvg = { viewBox: string; inner: string }

export type InvestmentOgComponent = {
  assetId: string
  symbol: string
  weightBps: number
  icon?: string
}

export type InvestmentOgImageArgs = {
  investmentId: string
  bucketName: string
  status: 'OPEN' | 'RUNNING' | 'CLOSED'
  investedUsd: string
  valueUsd: string
  pnlUsd: string
  pnlPct: string
  openAt?: Date | null
  closeAt?: Date | null
  asOf?: Date | null
  components: Array<InvestmentOgComponent>
}

const OG_WIDTH = 1200
const OG_HEIGHT = 630
const OG_FONT_FAMILY = 'Courier Prime'
const OG_FONT_FILE = 'CourierPrime-Regular.ttf'
const POSITIVE_COLOR = '#0b8a3b'
const NEGATIVE_COLOR = '#c62828'
const NEUTRAL_COLOR = '#000000'

const FALLBACK_BG_RGB = [255, 255, 255] as const
const FALLBACK_FG_RGB = [0, 0, 0] as const

const nodeRequire = createRequire(import.meta.url)
let cachedResvg: ResvgCtor | null = null
let cachedBoringLogo: InlineSvg | null = null
let cachedOgFontPath: string | null | undefined
const cachedTokenIconDataUriByPath = new Map<string, string | null>()
let cachedFallbackOgPng: Uint8Array | null = null

let cachedCrc32Table: Uint32Array | null = null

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

function getBoringLogoInlineSvg(): InlineSvg {
  if (cachedBoringLogo) return cachedBoringLogo

  const parsed = parseInlineSvg(boringLogoSvgRaw)
  if (parsed) {
    cachedBoringLogo = parsed
    return parsed
  }

  cachedBoringLogo = {
    viewBox: '0 0 200 36',
    inner: `<rect x="0" y="0" width="200" height="36" fill="#FFFFFF" stroke="#000000" stroke-width="1" shape-rendering="crispEdges" />\n<text x="100" y="18" font-family="${OG_FONT_FAMILY}, monospace" font-size="14" fill="#000000" font-weight="700" text-anchor="middle" dominant-baseline="middle">The Boring Capital</text>`,
  }
  return cachedBoringLogo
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

function formatFallback(digits: number): string {
  if (!Number.isInteger(digits) || digits < 0) return '0'
  if (digits === 0) return '0'
  return `0.${'0'.repeat(digits)}`
}

function formatNumber(value: number, digits: number): string {
  if (!Number.isFinite(value)) return formatFallback(digits)
  return value.toFixed(digits)
}

function formatMoneyWithCommas(value: number): string {
  const abs = Math.abs(value)
  const [wholeRaw, fracRaw] = formatNumber(abs, 2).split('.')
  const whole = wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${whole}.${fracRaw}`
}

function parseFiniteDecimal(value: string | number | null | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return 0
  const trimmed = value.trim()
  if (!trimmed.length) return 0
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return 0
  return parsed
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

function colorForSignedValue(value: number): string {
  if (value > 0) return POSITIVE_COLOR
  if (value < 0) return NEGATIVE_COLOR
  return NEUTRAL_COLOR
}

function formatSignedPct(value: number): string {
  const sign = value > 0 ? '+' : ''
  return `${sign}${formatNumber(value, 2)}%`
}

function formatSignedUsd(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : ''
  return `${sign}${formatMoneyWithCommas(value)}`
}

function formatBpsPct(weightBps: number): string {
  const clamped = Math.max(0, Math.min(10_000, Math.trunc(weightBps)))
  const pct = clamped / 100
  return `${formatNumber(pct, 2)}%`
}

function formatMetaDate(value: Date | null | undefined): string {
  if (!value) return '-'
  return formatUtcYMD(value)
}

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
  const stride = 1 + width * bytesPerPixel
  const raw = new Uint8Array(stride * height)

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride
    raw[rowStart] = 0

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
  ihdr[8] = 8
  ihdr[9] = 2
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const signature = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])
  const idat = new Uint8Array(nodeRequire('node:zlib').deflateSync(raw))

  return concatBytes([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ])
}

function renderInvestmentOgSvg(args: InvestmentOgImageArgs): string {
  const investmentId = normalizeSpaces(args.investmentId)
  const bucketName = normalizeSpaces(args.bucketName) || 'Untitled bucket'
  const status = normalizeSpaces(args.status).toUpperCase() || 'OPEN'
  const openLabel = formatMetaDate(args.openAt ?? null)
  const closeLabel =
    status === 'CLOSED' ? formatMetaDate(args.closeAt ?? null) : 'NOW'
  const nowLabel = formatMetaDate(args.asOf ?? null)

  const pnlPctNumber = parseFiniteDecimal(args.pnlPct)
  const pnlUsdNumber = parseFiniteDecimal(args.pnlUsd)
  const investedNumber = parseFiniteDecimal(args.investedUsd)
  const valueNumber = parseFiniteDecimal(args.valueUsd)

  const pnlColor = colorForSignedValue(pnlPctNumber)
  const pnlUsdColor = colorForSignedValue(pnlUsdNumber)

  const pnlPctLabel = escapeXml(formatSignedPct(pnlPctNumber))
  const pnlUsdLabel = escapeXml(formatSignedUsd(pnlUsdNumber))
  const investedLabel = escapeXml(formatMoneyWithCommas(investedNumber))
  const valueLabel = escapeXml(formatMoneyWithCommas(valueNumber))

  const shortInvestmentId = truncateMiddle(investmentId, 14)
  const subtitle = escapeXml(
    `${truncateMiddle(bucketName.toUpperCase(), 28)} INVESTMENT // ${shortInvestmentId}`,
  )

  const components = [...args.components]
    .map((component) => ({
      symbol:
        normalizeSpaces(component.symbol).toUpperCase() ||
        normalizeSpaces(component.assetId).toUpperCase(),
      weightBps: Math.max(0, Math.min(10_000, component.weightBps)),
      icon: getLocalIconDataUri(component.icon),
    }))
    .sort((a, b) => b.weightBps - a.weightBps)

  const topComponents = components.slice(0, 3)
  const overflowCount = Math.max(0, components.length - topComponents.length)
  const iconSize = 18
  const contentShiftY = -86
  const mixRowCenterY = 608 + contentShiftY
  const mixEntryWidth = 330
  const mixEntryTextXOffset = iconSize + 10
  const mixEntries = topComponents.map(
    (component) =>
      `${truncateMiddle(component.symbol, 8)} ${formatBpsPct(component.weightBps)}`,
  )
  if (overflowCount > 0) mixEntries.push(`+${overflowCount} MORE`)
  if (mixEntries.length === 0) mixEntries.push('NO COMPONENTS')
  const footerOverflowIndex = Math.max(0, Math.min(3, mixEntries.length - 1))
  const visibleMixEntryCount = footerOverflowIndex + 1
  const mixEntryStartX = Math.max(
    52,
    Math.round((OG_WIDTH - visibleMixEntryCount * mixEntryWidth) / 2),
  )

  const componentMixSvg = mixEntries
    .map((item, index) => {
      const entryX = mixEntryStartX + index * mixEntryWidth
      const isOverflow = index >= topComponents.length
      const iconHref = isOverflow ? undefined : topComponents[index]?.icon
      const textX = entryX + (iconHref ? mixEntryTextXOffset : 0)
      const iconSvg = iconHref
        ? `<image x="${entryX}" y="${Math.round(mixRowCenterY - iconSize / 2)}" width="${iconSize}" height="${iconSize}" href="${escapeXml(iconHref)}" preserveAspectRatio="xMidYMid meet" />`
        : ''

      const separatorSvg =
        index > 0
          ? `<text x="${entryX - 20}" y="${mixRowCenterY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="22" fill="#444444" dominant-baseline="middle">|</text>`
          : ''

      return `${separatorSvg}${iconSvg}<text x="${textX}" y="${mixRowCenterY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="22" fill="#000000" dominant-baseline="middle">${escapeXml(item)}</text>`
    })
    .slice(0, footerOverflowIndex + 1)
    .join('')

  const brandLogo = getBoringLogoInlineSvg()
  const cornerShell = renderBucketCornerShellSvg({
    width: OG_WIDTH,
    height: OG_HEIGHT,
    idPrefix: 'investment-og',
    fontFamily: OG_FONT_FAMILY,
    brandLogo,
  })
  const subtitleY = 166 + contentShiftY
  const pnlPctY = 272 + contentShiftY
  const pnlUsdY = 354 + contentShiftY
  const statsTopY = 390 + contentShiftY
  const statsBottomY = 554 + contentShiftY
  const investedLabelY = 424 + contentShiftY
  const investedValueY = 474 + contentShiftY
  const valueLabelY = 424 + contentShiftY
  const valueValueY = 474 + contentShiftY
  const openLabelY = 424 + contentShiftY
  const openValueY = 474 + contentShiftY
  const closeLabelY = 424 + contentShiftY
  const closeValueY = 474 + contentShiftY
  const headlineCenterX = Math.round(OG_WIDTH / 2)

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  ${cornerShell.baseSvg}

  <text x="${headlineCenterX}" y="${subtitleY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="24" fill="#444444" text-anchor="middle">${subtitle}</text>
  <text x="${headlineCenterX}" y="${pnlPctY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="118" font-weight="700" fill="${pnlColor}" text-anchor="middle">${pnlPctLabel}</text>
  <text x="${headlineCenterX}" y="${pnlUsdY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="64" fill="${pnlUsdColor}" text-anchor="middle">${pnlUsdLabel}</text>

  <rect x="42" y="${statsTopY}" width="1116" height="164" fill="none" stroke="#000000" stroke-width="1"/>
  <line x1="321" y1="${statsTopY}" x2="321" y2="${statsBottomY}" stroke="#000000" stroke-width="1"/>
  <line x1="600" y1="${statsTopY}" x2="600" y2="${statsBottomY}" stroke="#000000" stroke-width="1"/>
  <line x1="879" y1="${statsTopY}" x2="879" y2="${statsBottomY}" stroke="#000000" stroke-width="1"/>

  <text x="60" y="${investedLabelY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="16" fill="#555555">INVESTED</text>
  <text x="60" y="${investedValueY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="42" fill="#000000">${investedLabel}</text>

  <text x="339" y="${valueLabelY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="16" fill="#555555">VALUE</text>
  <text x="339" y="${valueValueY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="42" fill="#000000">${valueLabel}</text>

  <text x="618" y="${openLabelY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="16" fill="#555555">OPEN</text>
  <text x="618" y="${openValueY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="42" fill="#000000">${escapeXml(
    openLabel,
  )}</text>

  <text x="897" y="${closeLabelY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="16" fill="#555555">${escapeXml(
    closeLabel === 'NOW' ? 'NOW' : 'CLOSE',
  )}</text>
  <text x="897" y="${closeValueY}" font-family="${OG_FONT_FAMILY}, monospace" font-size="42" fill="#000000">${escapeXml(
    closeLabel === 'NOW' ? nowLabel : closeLabel,
  )}</text>

  ${componentMixSvg}

  ${cornerShell.brandOverlaySvg}
</svg>`
}

export function renderInvestmentOgPng(args: InvestmentOgImageArgs): Uint8Array {
  const svg = renderInvestmentOgSvg(args)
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

export function renderInvestmentOgFallbackPng(): Uint8Array {
  if (cachedFallbackOgPng) return cachedFallbackOgPng

  cachedFallbackOgPng = generateSolidPng({
    width: OG_WIDTH,
    height: OG_HEIGHT,
    bgRgb: FALLBACK_BG_RGB,
    borderRgb: FALLBACK_FG_RGB,
  })

  return cachedFallbackOgPng
}
