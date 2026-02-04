export const TOTAL_WEIGHT_BPS = 10_000
export const MIN_COMPONENT_BPS = 1

export function normalizeComponentsToTotal<T extends { weightBps: number }>(
  components: Array<T>,
  totalBps: number,
): Array<T> {
  if (components.length === 0) return components

  const sum = components.reduce((acc, c) => acc + c.weightBps, 0)
  if (sum === totalBps) return components
  if (sum <= 0) {
    const per = Math.floor(totalBps / components.length)
    const rem = totalBps - per * components.length
    return components.map((c, idx) => ({
      ...c,
      weightBps: per + (idx < rem ? 1 : 0),
    }))
  }

  const exact = components.map((c) => (c.weightBps / sum) * totalBps)
  const floored = exact.map((x) => Math.floor(x))

  let flooredSum = floored.reduce((acc, x) => acc + x, 0)
  let remainder = totalBps - flooredSum

  for (let i = 0; i < floored.length; i++) {
    if (floored[i] >= MIN_COMPONENT_BPS) continue
    const needed = MIN_COMPONENT_BPS - floored[i]
    floored[i] = MIN_COMPONENT_BPS
    remainder -= needed
  }

  if (remainder > 0) {
    const order = exact
      .map((x, idx) => ({ idx, frac: x - Math.floor(x) }))
      .sort((a, b) => b.frac - a.frac)
    for (let i = 0; i < remainder; i++) {
      floored[order[i % order.length].idx] += 1
    }
  } else if (remainder < 0) {
    const order = floored
      .map((x, idx) => ({ idx, x }))
      .sort((a, b) => b.x - a.x)
    for (let i = 0; i < Math.abs(remainder); i++) {
      const j = order[i % order.length].idx
      if (floored[j] > MIN_COMPONENT_BPS) floored[j] -= 1
    }
  }

  flooredSum = floored.reduce((acc, x) => acc + x, 0)
  if (flooredSum !== totalBps) {
    const delta = totalBps - flooredSum
    const last = floored.length - 1
    floored[last] = Math.max(MIN_COMPONENT_BPS, floored[last] + delta)
  }

  return components.map((c, idx) => ({ ...c, weightBps: floored[idx] }))
}
