---
name: bucket-frontend-terminal-ui
description: 'Build and maintain Bucket app UI using the terminal design system, TanStack Router file routes, and feature modules under src/client. Use when adding pages, components, charts, wallet UX, or polishing UI/UX.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Frontend + Terminal UI

## Scope

Use this skill for:

- Adding/modifying pages (`src/routes/*`)
- Building feature modules (`src/client/features/*`)
- Creating reusable UI primitives (`src/client/ui/*`)
- Wiring data fetching via tRPC + TanStack Query

## Non-negotiables (UI)

- Terminal look: monospace (Courier/system), black/white, **1px borders**, no shadows/gradients.
- Use Tailwind tokens `ink/paper/muted` and shared `t-*` classes in `src/styles.css`.
- Do not add runtime external fonts (no Google Fonts CDN).
- Preserve native `<summary>` affordances (`display: list-item`) unless you add an explicit chevron + state indicator.

Source of truth: root `AGENTS.md`.

## Key folders

- Routes (thin wiring): `src/routes/*`
- App router/providers: `src/client/router.tsx`
- Features:
  - `src/client/features/buckets/*`
  - `src/client/features/orders/*`
  - `src/client/features/portfolio/*`
  - `src/client/features/deposit/*`
  - `src/client/features/feed/*`
  - `src/client/features/leaderboard/*`
- UI primitives/layout:
  - `src/client/ui/components/*`
  - `src/client/ui/layout/*`
  - `src/client/ui/lib/*`
- Integrations:
  - tRPC: `src/client/integrations/trpc/react.ts`
  - TanStack Query: `src/client/integrations/tanstack-query/*`
  - Wallet: `src/client/integrations/wallet/*`, `src/client/integrations/near/wallet.tsx`

## Route authoring pattern

Route files should do:

1. Parse params/search
2. Prefetch loader data (optional)
3. Render a feature page component

Example skeleton (`src/routes/<domain>/<route>.tsx`):

```tsx
import { createFileRoute } from '@tanstack/react-router'

import { PortfolioPage } from '@/client/features/portfolio'

export const Route = createFileRoute('/portfolio/')({
  component: PortfolioPage,
})
```

## Feature module pattern

- Put domain logic and UI under `src/client/features/<domain>`.
- Export the page component from `index.ts`.
- Avoid deep cross-feature imports; expose a clean public surface via each feature’s `index.ts`.

Recommended layout:

```
features/<domain>/
  components/
  hooks/
  api/
  types.ts
  index.ts
```

## Data fetching (tRPC + TanStack Query)

- Prefer hooks in `features/<domain>/hooks/` that wrap tRPC calls and normalize/transform data.
- Keep “fetch + transform + UI state” out of the page component when it repeats.
- If you need prefetching for SSR/UX, use the existing route prefetch helpers in `src/client/integrations/tanstack-query/routePrefetch.ts`.

## Charts / visualizations

- Prefer the existing small utilities and minimal D3 usage already in the repo (`d3-array`, `d3-scale`, `d3-shape`).
- Keep charts monochrome/terminal-friendly.
- Always include a table fallback for key numbers when possible.

## Discovery questions (ask before building UI)

**1) What is the UI surface?**

- A) New top-level page (new route)
- B) New panel/card inside an existing page
- C) New reusable UI primitive
- D) A modal / dialog

**2) What data dependency exists?**

- A) Pure client-side state (no server)
- B) Read-only tRPC query
- C) tRPC mutation (writes)
- D) Needs realtime/polling (order status)

**3) What wallet context is required?**

- A) No wallet
- B) NEAR only
- C) EVM only
- D) Multi-chain (NEAR + EVM/Solana/etc.)

**4) What terminal UX pattern fits?**

- A) Table-first
- B) Stepper/progress bar (orders)
- C) Tabs by token/symbol
- D) Expandable details (`<details><summary>`)

## Implementation checklist

- [ ] Route file stays thin; feature page lives in `src/client/features/...`
- [ ] UI uses terminal tokens/classes; no new font CDN
- [ ] Error/empty/loading states handled
- [ ] If polling: stop on terminal states and show last updated time
- [ ] `pnpm check` passes
- [ ] Add/adjust tests if logic changed (`pnpm test` at minimum)

## Output contract

Provide:

- The new/updated route(s)
- The feature module exports updated (`index.ts`)
- UI screenshots are optional, but ensure the result matches the terminal design system
