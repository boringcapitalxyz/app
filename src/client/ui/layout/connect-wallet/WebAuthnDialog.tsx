import { useEffect } from 'react'

import { useWebAuthn } from '@/client/integrations/wallet/provider.client'

export function WebAuthnDialog() {
  const webauthn = useWebAuthn()

  useEffect(() => {
    if (!webauthn.isOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') webauthn.close()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [webauthn.close, webauthn.isOpen])

  if (!webauthn.isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-ink/40 p-3 sm:items-center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) webauthn.close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in with passkey"
        className="w-full max-w-md border border-ink bg-paper p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/static/icons/wallets/webauthn.svg"
              alt=""
              className="h-10 w-10"
            />
            <div className="min-w-0">
              <div className="text-t12 font-extrabold">
                Sign in with passkey
              </div>
              <div className="text-t10 text-muted">
                Use an existing passkey or create a new one.
              </div>
            </div>
          </div>

          <button type="button" className="t-btn" onClick={webauthn.close}>
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <button
            type="button"
            className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
            disabled={webauthn.isSigningIn || webauthn.isCreating}
            onClick={() => void webauthn.signIn()}
          >
            {webauthn.isSigningIn ? 'CONNECTING…' : 'USE EXISTING PASSKEY'}
          </button>

          {webauthn.error ? (
            <div className="t-panel text-t10 text-red-700">
              {webauthn.error}
            </div>
          ) : null}

          <div className="flex items-center gap-3 py-1">
            <div className="h-px flex-1 bg-ink/20" />
            <div className="text-t9 font-bold text-muted">OR</div>
            <div className="h-px flex-1 bg-ink/20" />
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              const formData = new FormData(event.currentTarget)
              const passkeyName = String(formData.get('passkeyName') ?? '')
              void webauthn.createNew(passkeyName)
            }}
          >
            <label className="block">
              <div className="text-t10 font-bold">Create new passkey</div>
              <input
                name="passkeyName"
                required
                className="t-input mt-2 w-full"
                placeholder="Passkey label (only visible to you)"
              />
            </label>

            <button
              type="submit"
              className="t-btn w-full disabled:cursor-not-allowed disabled:opacity-50"
              disabled={webauthn.isSigningIn || webauthn.isCreating}
            >
              {webauthn.isCreating ? 'CREATING…' : 'CREATE NEW PASSKEY'}
            </button>

            <div className="t-panel text-t10 text-muted">
              <span className="font-bold text-ink">
                Store your passkeys securely.
              </span>{' '}
              Losing your passkey can mean losing access permanently.
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
