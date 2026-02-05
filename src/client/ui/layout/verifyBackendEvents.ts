export const VERIFY_BACKEND_OPEN_EVENT = 'bucket:verify-backend:open'

let openSignal = 0

export function getVerifyBackendOpenSignal(): number {
  return openSignal
}

export function requestVerifyBackendOpen(): number {
  openSignal += 1
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VERIFY_BACKEND_OPEN_EVENT, { detail: openSignal }),
    )
  }
  return openSignal
}
