import { Link } from '@tanstack/react-router'

import { useNearWallet } from '@/integrations/near/wallet'

export default function Header() {
  const { isReady, initError, accountId, connect, signOut } = useNearWallet()

  return (
    <header className="sticky top-0 z-50 border-b-2 border-black bg-amber-50">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link
          to="/baskets"
          className="font-mono text-base font-bold tracking-tight underline decoration-2 underline-offset-4"
        >
          Crypto Basket Builder
        </Link>

        <div className="flex items-center gap-4 font-mono text-sm">
          <nav className="flex items-center gap-4">
            <Link
              to="/baskets"
              className="underline decoration-2 underline-offset-4 opacity-80 hover:opacity-100"
              activeProps={{ className: 'opacity-100' }}
            >
              Baskets
            </Link>
            <Link
              to="/portfolio"
              className="underline decoration-2 underline-offset-4 opacity-80 hover:opacity-100"
              activeProps={{ className: 'opacity-100' }}
            >
              Portfolio
            </Link>
          </nav>

          {initError ? (
            <span
              className="hidden text-xs text-red-700 sm:inline"
              title={initError}
            >
              wallet error
            </span>
          ) : null}

          {accountId ? (
            <div className="flex items-center gap-2">
              <span className="hidden max-w-[10rem] truncate text-xs opacity-80 sm:inline">
                {accountId}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="border-2 border-black bg-white px-2 py-1 text-xs font-bold shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-amber-100"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={!isReady}
              className="border-2 border-black bg-black px-2 py-1 text-xs font-bold text-amber-50 shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Connect
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
