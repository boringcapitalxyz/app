export const SLOW_THRESHOLD_MS = Number(
  process.env.HTTP_SLOW_THRESHOLD_MS ?? 1000,
)

const SERVICE_PATTERNS: Array<[RegExp, string]> = [
  [/coingecko\.com/i, 'coingecko'],
  [/stooq\.com/i, 'stooq'],
  [/fastnear/i, 'fastnear'],
  [/1click|oneclick|chaindefuser/i, 'oneclick'],
]

export function extractServiceName(url: string | URL): string {
  const urlStr = url.toString()
  for (const [pattern, name] of SERVICE_PATTERNS) {
    if (pattern.test(urlStr)) {
      return name
    }
  }
  try {
    return new URL(urlStr).hostname
  } catch {
    return 'unknown'
  }
}
