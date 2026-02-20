import type { Connector } from 'wagmi'

import type { ChainType } from '@/client/integrations/wallet'

export function isPasskeySupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    window.isSecureContext === true &&
    typeof navigator.credentials !== 'undefined'
  )
}

export function getWalletIconSrc(connector: Connector) {
  switch (connector.id) {
    case 'walletConnect':
      return '/static/icons/wallets/wallet-connect.svg'
    case 'coinbaseWallet':
    case 'coinbaseWalletSDK':
      return '/static/icons/wallets/coinbase-wallet.svg'
    case 'metaMask':
    case 'metaMaskSDK':
      return '/static/icons/wallets/meta-mask.svg'
    default:
      return connector.icon?.trim()
  }
}

export function getChainMeta(chainType: ChainType): {
  icon: string
  label: string
} {
  switch (chainType) {
    case 'near':
      return {
        icon: '/static/icons/wallets/near-wallet-selector.svg',
        label: 'NEAR Protocol',
      }
    case 'evm':
      return {
        icon: '/static/icons/wallets/wallet-connect.svg',
        label: 'EVM',
      }
    case 'solana':
      return {
        icon: '/static/icons/wallets/solana-logo-mark.svg',
        label: 'Solana',
      }
    case 'ton':
      return {
        icon: '/static/icons/wallets/ton.svg',
        label: 'TON',
      }
    case 'stellar':
      return {
        icon: '/static/icons/network/stellar.svg',
        label: 'Stellar',
      }
    case 'tron':
      return {
        icon: '/static/icons/network/tron.svg',
        label: 'Tron',
      }
    case 'webauthn':
      return {
        icon: '/static/icons/wallets/webauthn.svg',
        label: 'Passkey',
      }
  }
}
