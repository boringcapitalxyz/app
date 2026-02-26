type InlineLoadingIndicatorProps = {
  isLoading: boolean
  label?: string
  className?: string
  iconClassName?: string
  labelClassName?: string
}

export function InlineLoadingIndicator({
  isLoading,
  label,
  className,
  iconClassName,
  labelClassName,
}: InlineLoadingIndicatorProps) {
  if (!isLoading) return null

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 text-t9 text-muted',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className={[
          'icon-[lucide--loader] h-4 w-4 shrink-0 animate-spin',
          iconClassName,
        ]
          .filter(Boolean)
          .join(' ')}
      />
      {label ? (
        <span
          className={['leading-none', labelClassName].filter(Boolean).join(' ')}
        >
          {label}
        </span>
      ) : null}
    </span>
  )
}
