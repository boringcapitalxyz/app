export const CONNECT_WALLET_OPEN_EVENT = 'basket:connect-wallet:open'

let openSignal = 0

export function getConnectWalletOpenSignal(): number {
  return openSignal
}

export function requestConnectWalletOpen(): number {
  openSignal += 1
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CONNECT_WALLET_OPEN_EVENT, { detail: openSignal }),
    )
  }
  return openSignal
}
