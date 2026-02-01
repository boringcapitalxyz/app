export function getMaxUsdc(): number {
  const raw = (process.env.E2E_MAX_USDC ?? '').trim()
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return 2
  return n
}

export function getDepositAmount(): string {
  const raw = (process.env.E2E_DEPOSIT_AMOUNT ?? '').trim()
  if (!raw) return '0.5'
  return raw
}

export function assertDepositAmountWithinMaxUsdc(maxUsdc: number) {
  // The UI prints formatted amounts; we enforce the configured input amount as a proxy.
  // For safety we also ensure the user-provided amount is <= maxUsdc.
  const input = getDepositAmount()
  const n = Number(input)
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid E2E_DEPOSIT_AMOUNT: ${input}`)
  }
  if (n > maxUsdc) {
    throw new Error(
      `Refusing to run: E2E_DEPOSIT_AMOUNT (${n}) exceeds E2E_MAX_USDC (${maxUsdc}).`,
    )
  }
}
