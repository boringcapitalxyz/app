# Client Directory Structure

This document defines the organization of `src/client/`. Follow these conventions when adding new code.

## Directory Layout

```
src/client/
├── features/          # Domain folders (buckets, orders, portfolio, ...)
│   └── <domain>/
│       ├── components/  # Domain UI + page components (FeaturePage, cards, panels)
│       ├── hooks/       # Domain hooks (fetch + transform + state)
│       ├── api/         # Feature-level client calls (wrap tRPC)
│       ├── types.ts     # Feature-local types (if needed)
│       └── index.ts     # Public exports for the feature
├── ui/
│   ├── components/     # Reusable primitives (Card, Table, Tabs, Modal, ...)
│   ├── layout/         # App layout pieces (Header, Shell, PageSection, ...)
│   └── state/          # Loading/Error/Empty wrappers (optional)
├── integrations/       # Library integrations (tRPC, TanStack Query, NEAR wallet, ...)
└── router.tsx          # Router initialization + top-level providers
```

## Rules

### routes/

- Keep `src/routes/*` as wiring only: route params + loader prefetch + render `<FeaturePage />`.
- Route files should import pages from `@/client/features/<domain>`.

### features/

- Put anything domain-specific under `src/client/features/<domain>/...`.
- Avoid cross-feature deep imports; expose the public surface via `src/client/features/<domain>/index.ts`.
- Prefer feature hooks (`hooks/`) for repeated “fetch + transform + state” instead of duplicating logic in components.

### ui/

- `src/client/ui/*` is for reusable building blocks only (no domain-specific assumptions).
- Layout components belong in `src/client/ui/layout/`.

### integrations/

- Keep external-library glue code here (providers, adapters, small wrappers).
- Avoid domain logic inside integrations.

## Import Order (eslint)

1. External packages (`react`, `@tanstack/...`)
2. Relative imports (`./...`, `../...`)
3. Internal alias imports (`@/...`)
