import type { ComponentPropsWithoutRef } from 'react'

type BasketAmountInputProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>

export function BasketAmountInput({
  className,
  ...props
}: BasketAmountInputProps) {
  return (
    <input
      type="text"
      className={['t-input w-full font-mono tabular-nums', className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  )
}
