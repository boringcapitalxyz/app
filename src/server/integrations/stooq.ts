import { fetchText } from '../lib/http'

export type StooqDailyBar = {
  t: Date
  close: number
}

function parseNumber(v: string): number | null {
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return n
}

export function parseStooqDailyCsv(csvText: string): Array<StooqDailyBar> {
  const lines = csvText.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const header = lines[0]?.split(',') ?? []
  const dateIdx = header.indexOf('Date')
  const closeIdx = header.indexOf('Close')
  if (dateIdx < 0 || closeIdx < 0) return []

  const bars: Array<StooqDailyBar> = []

  for (const line of lines.slice(1)) {
    if (!line.trim()) continue
    const cols = line.split(',')
    const dateStr = cols[dateIdx]?.trim()
    const closeStr = cols[closeIdx]?.trim()
    if (!dateStr || !closeStr) continue

    const close = parseNumber(closeStr)
    if (close === null) continue

    const t = new Date(`${dateStr}T00:00:00Z`)
    if (Number.isNaN(t.getTime())) continue

    bars.push({ t, close })
  }

  bars.sort((a, b) => a.t.getTime() - b.t.getTime())
  return bars
}

export async function stooqDaily(args: {
  symbol: string
}): Promise<Array<StooqDailyBar>> {
  const url = new URL('https://stooq.com/q/d/l/')
  url.searchParams.set('s', args.symbol)
  url.searchParams.set('i', 'd')

  const csvText = await fetchText(url, { headers: { accept: 'text/csv' } })
  return parseStooqDailyCsv(csvText)
}
