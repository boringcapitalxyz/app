import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'

export type TokenSymbolTabOption = {
  symbol: string
  icon?: string
}

export function TokenSymbolTabs({
  onChange,
  options,
  testId,
  value,
}: {
  value: string
  options: Array<TokenSymbolTabOption>
  onChange: (next: string) => void
  testId?: string
}) {
  const selectedSymbolIndex = options.findIndex((s) => s.symbol === value)
  const selectedTabIndex = selectedSymbolIndex >= 0 ? selectedSymbolIndex : 0

  return (
    <TabGroup
      selectedIndex={selectedTabIndex}
      onChange={(idx) => {
        const next = options.at(idx)?.symbol
        if (next) onChange(next)
      }}
    >
      <TabList
        className="inline-flex flex-wrap border border-ink bg-paper"
        data-testid={testId}
      >
        {options.map((s, idx) => (
          <Tab
            key={s.symbol}
            data-testid={testId ? `${testId}-${s.symbol}` : undefined}
            className={({ selected }) =>
              [
                'flex items-center gap-1 px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                idx === options.length - 1 ? '' : 'border-r border-ink',
                selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
              ].join(' ')
            }
          >
            {idx === options.length - 1 ? (
              <>
                <span>{s.symbol}</span>
                {s.icon ? (
                  <img src={s.icon} alt="" className="h-4 w-4 object-contain" />
                ) : null}
              </>
            ) : (
              <>
                {s.icon ? (
                  <img src={s.icon} alt="" className="h-4 w-4 object-contain" />
                ) : null}
                <span>{s.symbol}</span>
              </>
            )}
          </Tab>
        ))}
      </TabList>

      <TabPanels className="sr-only">
        {options.map((s) => (
          <TabPanel key={s.symbol}>{s.symbol}</TabPanel>
        ))}
      </TabPanels>
    </TabGroup>
  )
}
