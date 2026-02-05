import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

type VerifyBackendDialogClientComponent = ComponentType

export default function VerifyBackendDialog() {
  const [Impl, setImpl] = useState<VerifyBackendDialogClientComponent | null>(
    null,
  )

  useEffect(() => {
    let cancelled = false

    void import('./VerifyBackendDialog.client').then((mod) => {
      if (cancelled) return
      setImpl(() => mod.default)
    })

    return () => {
      cancelled = true
    }
  }, [])

  if (!Impl) return null

  return <Impl />
}
