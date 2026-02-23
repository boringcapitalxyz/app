import { useEffect } from 'react'

export function Modal({
  isOpen,
  title,
  onClose,
  children,
  maxWidthClassName = 'max-w-lg',
}: {
  isOpen: boolean
  title?: string
  onClose: () => void
  children: React.ReactNode
  maxWidthClassName?: string
}) {
  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-[#002241]/35 p-3 sm:items-center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Dialog'}
        className={`w-full ${maxWidthClassName} rounded-sm border border-[#c6d6e8] bg-paper p-4`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? (
              <div className="font-slab text-t13 font-medium text-[#002241]">
                {title}
              </div>
            ) : null}
          </div>
          <button type="button" className="t-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className={title ? 'mt-4' : ''}>{children}</div>
      </div>
    </div>
  )
}
