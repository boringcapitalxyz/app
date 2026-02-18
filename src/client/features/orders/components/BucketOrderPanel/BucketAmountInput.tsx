import type { ComponentPropsWithoutRef } from 'react'

type BucketAmountInputProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>

export function BucketAmountInput({
  className,
  ...props
}: BucketAmountInputProps) {
  return (
    <input
      type="text"
      className={[
        't-input w-full min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-[32px] font-bold font-mono tabular-nums',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  )
}
