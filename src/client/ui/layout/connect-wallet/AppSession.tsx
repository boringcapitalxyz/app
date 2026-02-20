import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'

export function AppSession() {
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const isWalletConnected = Boolean(
    wallet.state.chainType && wallet.state.address,
  )

  if (account.mode === 'viewAs') {
    return (
      <div className="t-panel">
        <div className="t-panel-title">App</div>
        <div className="mt-1 text-t9 text-muted">
          Status: <span className="text-ink">READ-ONLY VIEW</span>
        </div>
        <div className="mt-2 text-t9 text-muted">
          Verification and app mutations are disabled while viewing as another
          address.
        </div>
      </div>
    )
  }

  return (
    <div className="t-panel">
      <div className="t-panel-title">App</div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-t9 text-muted">
        <div>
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
          <div className="tabular-nums">
            <Address address={auth.session.intentsUserId} />
          </div>
        ) : null}
      </div>

      {!auth.isLoggedIn && isWalletConnected ? (
        <div className="mt-2 text-t9 text-muted">
          Verify your connected wallet to create buckets.
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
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

      {!auth.isLoggedIn && isWalletConnected && !auth.canLoginWithWallet ? (
        <div className="mt-2 text-t9 text-red-700">
          App login is supported only for EVM, Solana, NEAR, and Passkey
          wallets.
        </div>
      ) : null}

      {auth.loginError ? (
        <div className="mt-2 text-t9 text-red-700">{auth.loginError}</div>
      ) : null}
    </div>
  )
}
