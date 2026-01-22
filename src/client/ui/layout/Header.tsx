import { Link } from '@tanstack/react-router'

import logoWordmarkUrl from '@assets/boringlogo-m.svg?url'
import { useNearWallet } from '@/client/integrations/near/wallet'

export default function Header() {
  const { isReady, initError, accountId, connect, signOut } = useNearWallet()

  return (
    <header className="border-b border-ink pb-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link
          to="/baskets"
          aria-label="Home"
          className="order-1 shrink-0 rounded-sm opacity-80 hover:opacity-100"
        >
          <img src={logoWordmarkUrl} alt="" className="h-10 w-auto" />
        </Link>

        <div className="order-2 ml-auto flex items-center gap-3 text-t10 sm:order-3">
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

        <nav className="order-3 flex w-full flex-wrap items-center gap-x-5 gap-y-2 text-t12 sm:order-2 sm:w-auto">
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
    </header>
  )
}
