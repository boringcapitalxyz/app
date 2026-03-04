import { useRef } from 'react'

import type { MutableRefObject } from 'react'

/**
 * Stores the latest value in a stable ref so effects can avoid depending on
 * unstable object wrappers (for example mutation result objects).
 */
export function useLatestRef<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value)
  ref.current = value
  return ref
}
