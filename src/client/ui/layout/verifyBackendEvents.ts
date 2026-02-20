import {
  CONNECT_WALLET_OPEN_EVENT,
  getConnectWalletOpenSignal,
  requestConnectWalletOpen,
} from './connectWalletEvents'

// Deprecated: verification prompts are routed through ConnectWallet.
export const VERIFY_BACKEND_OPEN_EVENT = CONNECT_WALLET_OPEN_EVENT

export function getVerifyBackendOpenSignal(): number {
  return getConnectWalletOpenSignal()
}

export function requestVerifyBackendOpen(): number {
  return requestConnectWalletOpen()
}
