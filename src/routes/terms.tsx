import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/terms')({
  component: TermsPage,
})

function TermsPage() {
  return (
    <main className="t-page space-y-3">
      <h1 className="t-page-title">Terms of Use</h1>
      <p className="t-page-subtitle">Last updated: March 4, 2026</p>

      <section className="t-panel space-y-3 text-t10 leading-relaxed">
        <p>
          The Boring Capital application is provided for informational and
          experimental purposes. By using this software, you accept full
          responsibility for your own decisions, transactions, and risk
          management.
        </p>
        <p>
          This software is provided "as is" without warranties of any kind,
          including merchantability, fitness for a particular purpose, and
          non-infringement.
        </p>
        <p>
          Cryptoassets and on-chain transactions are high risk. You can lose all
          funds. Confirm all transaction details in your wallet before signing.
        </p>
        <p>
          If you do not agree with these terms, do not use this application.
        </p>
      </section>

      <section className="t-panel space-y-2 text-t10 leading-relaxed">
        <h2 className="t-panel-title">Contact</h2>
        <p>
          Questions about these terms:{' '}
          <a href="mailto:gm@pysr.xyz" className="t-link">
            gm@pysr.xyz
          </a>
        </p>
      </section>
    </main>
  )
}
