import { createContext, useContext } from 'react'

export function createContextOrThrow<TValue>(name: string) {
  const ctx = createContext<TValue | null>(null)

  return {
    Provider: ctx.Provider,
    use() {
      const value = useContext(ctx)
      if (!value) {
        throw new Error(`${name}.use must be used within a provider`)
      }
      return value
    },
  }
}
