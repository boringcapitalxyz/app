import type { Page } from '@playwright/test'

function normalize(s: string) {
  return s.trim().toLowerCase()
}

export async function selectFundingAsset(
  page: Page,
  opts: {
    symbol: 'USDC' | 'USDT'
    chainPreference: Array<string>
    kind: 'evm' | 'solana' | 'near'
  },
) {
  const select = page.getByLabel('Funding asset')

  // Wait for options to populate.
  await select.waitFor({ state: 'visible', timeout: 30_000 })

  const options = await select.evaluate((el) => {
    const s = el as HTMLSelectElement
    return Array.from(s.options).map((o) => ({ value: o.value, label: o.text }))
  })

  const symbol = normalize(opts.symbol)
  const chainPreference = opts.chainPreference.map(normalize)

  const isKindMatch = (value: string) => {
    const v = normalize(value)

    if (opts.kind === 'evm') {
      return (
        (v.startsWith('1cs_v1:') && v.includes(':erc20:')) ||
        /^nep141:[a-z0-9]+-0x[a-f0-9]{40}/.test(v)
      )
    }

    if (opts.kind === 'solana') {
      return v.startsWith('1cs_v1:sol:spl:') || v.startsWith('nep141:sol-')
    }

    return v.startsWith('nep141:') && !/^nep141:[a-z0-9]+-/.test(v)
  }

  const matches = options.filter(
    (o) => isKindMatch(o.value) && normalize(o.label).includes(symbol),
  )

  if (!matches.length) {
    throw new Error(
      `No funding assets matched (${opts.kind}, ${opts.symbol}). Available values: ${options
        .map((o) => o.value)
        .join(', ')}`,
    )
  }

  const pick = () => {
    for (const chain of chainPreference) {
      const found = matches.find((m) => {
        const value = normalize(m.value)
        return (
          value.includes(`:${chain}:`) || value.startsWith(`nep141:${chain}-`)
        )
      })
      if (found) return found
    }
    if (opts.kind === 'evm') {
      throw new Error(
        `Refusing to pick an EVM funding asset outside E2E_EVM_CHAIN_PREFERENCE. Matched values: ${matches
          .map((m) => m.value)
          .join(', ')}`,
      )
    }
    return matches[0]
  }

  const chosen = pick()
  await select.selectOption({ value: chosen.value })
  return chosen.value
}
