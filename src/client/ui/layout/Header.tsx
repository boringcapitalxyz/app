import logoUrl from '@assets/boringlogo-s.svg?url'
import { Link } from '@tanstack/react-router'

import { useNearWallet } from '@/client/integrations/near/wallet'

export default function Header() {
  const { isReady, initError, accountId, connect, signOut } = useNearWallet()

  return (
    <header className="border-b border-ink pb-2">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          <Link
            to="/baskets"
            aria-label="Home"
            className="rounded-sm opacity-80 hover:opacity-100"
          >
            <img src={logoUrl} alt="" className="h-7 w-7" />
          </Link>

          <nav className="flex items-center gap-5 text-t12">
            <Link
              to="/baskets"
              aria-label="Baskets"
              className="opacity-70 hover:opacity-100"
              activeProps={{ className: 't-link font-bold opacity-100' }}
            >
              [CREATE]
            </Link>
            <Link
              to="/feed"
              aria-label="Feed"
              className="opacity-70 hover:opacity-100"
              activeProps={{ className: 't-link font-bold opacity-100' }}
            >
              [FEED]
            </Link>
            <Link
              to="/portfolio"
              aria-label="Portfolio"
              className="opacity-70 hover:opacity-100"
              activeProps={{ className: 't-link font-bold opacity-100' }}
            >
              [PORTFOLIO]
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3 text-t10">
          {initError ? (
            <span className="hidden text-red-700 sm:inline" title={initError}>
              wallet error
            </span>
          ) : null}

          {accountId ? (
            <div className="flex items-center gap-2">
              <span className="hidden max-w-[10rem] truncate opacity-70 sm:inline">
                {accountId}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="t-btn"
              >
                DISCONNECT
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={!isReady}
              className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              CONNECT
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
