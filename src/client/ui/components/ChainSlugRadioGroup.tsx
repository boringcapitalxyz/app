import { Radio, RadioGroup } from '@headlessui/react'

import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'

export type ChainSlugOption = {
  slug: string
  label: string
}

export function ChainSlugRadioGroup({
  ariaLabel,
  onChange,
  options,
  testId,
  value,
}: {
  ariaLabel: string
  value: string
  options: Array<ChainSlugOption>
  onChange: (next: string) => void
  testId?: string
}) {
  return (
    <RadioGroup
      value={value}
      onChange={onChange}
      aria-label={ariaLabel}
      className="flex flex-wrap gap-2"
      data-testid={testId}
    >
      {options.map((option) => {
        const isSelected = value === option.slug
        const iconSrc = getChainIconSrcFromSlug(option.slug, {
          selected: isSelected,
          fallback: '/static/icons/wallets/wallet-connect.svg',
        })

        return (
          <Radio
            key={option.slug}
            value={option.slug}
            as="button"
            type="button"
            title={option.label}
            data-testid={testId ? `${testId}-${option.slug}` : undefined}
            className={({ checked }) =>
              [
                'flex items-center gap-1 border border-ink px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                checked ? 'bg-ink text-paper' : 'bg-paper text-ink',
              ].join(' ')
            }
          >
            {iconSrc ? (
              <img src={iconSrc} alt="" className="h-4 w-4 object-contain" />
            ) : null}
            <span>{getChainAbbrFromSlug(option.slug)}</span>
          </Radio>
        )
      })}
    </RadioGroup>
  )
}
