import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'

export function AppSession() {
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const isWalletConnected = Boolean(
    wallet.state.chainType && wallet.state.address,
  )

  if (account.mode === 'viewAs') {
    return (
      <div className="flex flex-col gap-2">
        <div className="text-t9 font-bold uppercase tracking-wide text-muted">
          App Access
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-t9 text-muted">
              Status: <span className="text-ink">READ-ONLY VIEW</span>
            </div>
            <div className="text-t9 text-muted">
              Verification and app mutations are disabled while viewing as
              another address.
            </div>
          </div>

          <div className="shrink-0" />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        App Access
      </div>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-t9 text-muted">
            Status:{' '}
            <span className="text-ink">
              {auth.isLoading
                ? 'CHECKING'
                : auth.isLoggedIn
                  ? 'VERIFIED'
                  : 'UNVERIFIED'}
            </span>
          </div>

          {auth.session ? (
            <div className="text-t9 text-muted">
              Session:{' '}
              <span className="tabular-nums text-ink">
                <Address address={auth.session.intentsUserId} />
              </span>
            </div>
          ) : null}

          {!auth.isLoggedIn && isWalletConnected ? (
            <div className="text-t9 text-muted">
              Verify your connected wallet to create buckets.
            </div>
          ) : null}

          {!auth.isLoggedIn && isWalletConnected && !auth.canLoginWithWallet ? (
            <div className="text-t9 text-red-700">
              App login is supported only for EVM, Solana, NEAR, and Passkey
              wallets.
            </div>
          ) : null}

          {auth.loginError ? (
            <AppErrorPanel error={auth.loginError} className="mt-1" />
          ) : null}
        </div>

        <div className="shrink-0">
          {!auth.isLoggedIn ? (
            <button
              type="button"
              className="t-btn t-btn-primary"
              disabled={!auth.canLoginWithWallet || auth.isLoggingIn}
              onClick={() => void auth.login().catch(() => undefined)}
            >
              VERIFY
            </button>
          ) : (
            <button
              type="button"
              className="t-btn"
              disabled={auth.isLoggingOut}
              onClick={() => void auth.logout()}
            >
              LOG OUT
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
