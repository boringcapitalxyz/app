import { useEffect, useState } from 'react'

export function useOpenSignal(args: {
  eventName: string
  getCurrentSignal: () => number
}) {
  const { eventName, getCurrentSignal } = args
  const [openSignal, setOpenSignal] = useState(() => getCurrentSignal())

  useEffect(() => {
    if (typeof window === 'undefined') return

    setOpenSignal(getCurrentSignal())

    const onOpenRequested = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      if (typeof detail === 'number') {
        setOpenSignal(detail)
        return
      }
      setOpenSignal((n) => n + 1)
    }

    window.addEventListener(eventName, onOpenRequested)
    return () => {
      window.removeEventListener(eventName, onOpenRequested)
    }
  }, [eventName, getCurrentSignal])

  return { openSignal, setOpenSignal }
}
