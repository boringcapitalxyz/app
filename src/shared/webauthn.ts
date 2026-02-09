export function getRelyingPartyIdFromHostname(hostname: string): string {
  const value = hostname.trim()
  if (!value) return 'localhost'

  const isIpv4 =
    /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value) &&
    value.split('.').every((p) => {
      const n = Number(p)
      return Number.isInteger(n) && n >= 0 && n <= 255
    })
  if (isIpv4 || value === 'localhost') return value

  const parts = value.split('.')
  if (parts.length < 2) return value
  return parts.slice(-2).join('.')
}
