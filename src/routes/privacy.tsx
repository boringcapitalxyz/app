import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/privacy')({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <main className="t-page space-y-3">
      <h1 className="t-page-title">Privacy Policy</h1>
      <p className="t-page-subtitle">Last updated: March 4, 2026</p>

      <section className="t-panel space-y-3 text-t10 leading-relaxed">
        <p>
          The app can process wallet addresses, signed payloads, and order
          metadata needed to provide quotes, status updates, and portfolio
          views.
        </p>
        <p>
          We do not ask for centralized exchange passwords or private keys.
          Never share seed phrases or private keys through support channels.
        </p>
        <p>
          On-chain activity is public by design. Any wallet activity you perform
          may be visible on public blockchain explorers.
        </p>
        <p>
          Operational logs may include technical metadata (for example request
          timing and error traces) for reliability and security.
        </p>
      </section>

      <section className="t-panel space-y-2 text-t10 leading-relaxed">
        <h2 className="t-panel-title">Contact</h2>
        <p>
          Privacy questions:{' '}
          <a href="mailto:gm@pysr.xyz" className="t-link">
            gm@pysr.xyz
          </a>
        </p>
      </section>
    </main>
  )
}
