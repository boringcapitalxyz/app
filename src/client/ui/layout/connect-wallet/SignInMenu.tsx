import { getWalletIconSrc, isPasskeySupported } from './helpers'
import type { Dispatch, SetStateAction } from 'react'
import type { Connector } from 'wagmi'

import type { useWallet } from '@/client/integrations/wallet'

type WalletSignIn = ReturnType<typeof useWallet>['signIn']

type SignInMenuProps = {
  isOpen: boolean
  setIsOpen: Dispatch<SetStateAction<boolean>>
  signIn: WalletSignIn
  walletConnectConnectors: Array<Connector>
  injectedDetectedConnectors: Array<Connector>
  otherEvmConnectors: Array<Connector>
}

export function SignInMenu({
  isOpen,
  setIsOpen,
  signIn,
  walletConnectConnectors,
  injectedDetectedConnectors,
  otherEvmConnectors,
}: SignInMenuProps) {
  if (!isOpen) return null

  const passkeySupported = isPasskeySupported()

  return (
    <div
      role="dialog"
      aria-label="Sign in"
      className="absolute right-0 z-50 mt-2 w-[min(90vw,30rem)] border border-ink bg-paper p-2"
    >
      <div className="text-t10 font-bold">How do you want to sign in?</div>
      <div className="mt-4 grid grid-cols-1 gap-2">
        <div className="text-t9 font-bold uppercase tracking-wide text-muted">
          Popular options
        </div>

        <button
          type="button"
          className={`t-btn flex w-full items-center justify-start gap-3 p-2 text-left ${passkeySupported ? '' : 'opacity-60'}`}
          disabled={!passkeySupported}
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'webauthn' })
          }}
        >
          <img
            src="/static/icons/wallets/webauthn.svg"
            alt=""
            className="h-8 w-8"
          />
          <span className="text-t11 font-bold">Passkey</span>
        </button>

        <button
          type="button"
          className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'near' })
          }}
        >
          <img
            src="/static/icons/wallets/near-wallet-selector.svg"
            alt=""
            className="h-8 w-8"
          />
          <span className="text-t11 font-bold">NEAR Wallet</span>
        </button>

        {walletConnectConnectors.map((connector) => (
          <button
            key={`${connector.id}:${connector.uid}`}
            type="button"
            className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
            onClick={() => {
              setIsOpen(false)
              void signIn({ id: 'evm', connector })
            }}
          >
            <img
              src={
                getWalletIconSrc(connector) ??
                '/static/icons/wallets/wallet-connect.svg'
              }
              alt=""
              className="h-8 w-8"
            />
            <span className="text-t11 font-bold">{connector.name}</span>
          </button>
        ))}

        <button
          type="button"
          className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'ton' })
          }}
        >
          <img src="/static/icons/wallets/ton.svg" alt="" className="h-8 w-8" />
          <span className="text-t11 font-bold">TON Wallet</span>
        </button>

        <button
          type="button"
          className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'solana' })
          }}
        >
          <img
            src="/static/icons/wallets/solana-logo-mark.svg"
            alt=""
            className="h-8 w-8"
          />
          <span className="text-t11 font-bold">Solana Wallet</span>
        </button>

        <button
          type="button"
          className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'stellar' })
          }}
        >
          <img
            src="/static/icons/network/stellar.svg"
            alt=""
            className="h-8 w-8"
          />
          <span className="text-t11 font-bold">Stellar Wallet</span>
        </button>

        <button
          type="button"
          className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
          onClick={() => {
            setIsOpen(false)
            void signIn({ id: 'tron' })
          }}
        >
          <img
            src="/static/icons/network/tron.svg"
            alt=""
            className="h-8 w-8"
          />
          <span className="text-t11 font-bold">Tron Wallet</span>
        </button>

        {injectedDetectedConnectors.length ? (
          <>
            <div className="mt-3 text-t9 font-bold uppercase tracking-wide text-muted">
              Browser wallets
            </div>
            {injectedDetectedConnectors.map((connector) => (
              <button
                key={`${connector.id}:${connector.uid}`}
                type="button"
                className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'evm', connector })
                }}
              >
                <img
                  src={
                    getWalletIconSrc(connector) ??
                    '/static/icons/wallets/wallet-connect.svg'
                  }
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">{connector.name}</span>
              </button>
            ))}
          </>
        ) : null}

        {otherEvmConnectors.length ? (
          <>
            <div className="mt-3 text-t9 font-bold uppercase tracking-wide text-muted">
              Other EVM
            </div>
            {otherEvmConnectors.map((connector) => (
              <button
                key={`${connector.id}:${connector.uid}`}
                type="button"
                className="t-btn flex w-full items-center justify-start gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'evm', connector })
                }}
              >
                <img
                  src={
                    getWalletIconSrc(connector) ??
                    '/static/icons/wallets/wallet-connect.svg'
                  }
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">{connector.name}</span>
              </button>
            ))}
          </>
        ) : null}
      </div>
    </div>
  )
}
