type SignedColorClassOptions = {
  positive?: string
  negative?: string
  neutral?: string | null
  epsilon?: number
}

export function signedColorClass(
  value: number | null | undefined,
  options: SignedColorClassOptions = {},
): string | null {
  const epsilon = options.epsilon ?? 0
  const positive = options.positive ?? 'text-green-700'
  const negative = options.negative ?? 'text-red-700'
  const neutral = options.neutral ?? null

  if (typeof value !== 'number') return neutral
  if (!Number.isFinite(value)) return neutral

  if (value > epsilon) return positive
  if (value < -epsilon) return negative
  return neutral
}
