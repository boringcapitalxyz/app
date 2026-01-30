import { Link } from '@tanstack/react-router'

import logoUrl from '@assets/boringlogo-s.svg?url'

import ConnectWallet from './ConnectWallet'

export default function Header() {
  return (
    <header className="border-b border-ink pb-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link
          to="/baskets"
          aria-label="Home"
          className="order-1 shrink-0 rounded-sm opacity-80 hover:opacity-100"
        >
          <img src={logoUrl} alt="" className="h-10 w-auto" />
        </Link>

        <div className="order-2 ml-auto flex items-center gap-3 text-t10 sm:order-3">
          <ConnectWallet />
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
            to="/deposit"
            aria-label="Deposit"
            className="opacity-70 hover:opacity-100"
            activeProps={{ className: 't-link font-bold opacity-100' }}
          >
            [DEPOSIT]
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
