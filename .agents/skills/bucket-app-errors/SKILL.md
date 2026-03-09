---
name: bucket-app-errors
description: Maintain the Bucket app's structured error system across shared reason catalogs, server-side AppError normalization/logging/transport mapping, client normalization/presentation, and tests. Use when adding or changing user-facing failures, introducing new domain and reason pairs, migrating message-based logic, updating validation or field errors, or wiring errors through tRPC, HTTP, JSON-RPC, wallet, or market-data flows.
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket App Errors

Use this skill to keep error handling aligned with the post-redesign app-error model instead of reintroducing message-coupled behavior.

## Load Order

Read the repo rules first:

- `AGENTS.md`
- `src/server/AGENTS.md` when touching services, routes, or transport adapters
- `src/client/AGENTS.md` when touching hooks, components, or presenters

Pair this skill with adjacent Bucket skills when the task is larger than an error-only change:

- `$bucket-trpc-server` for route or service work
- `$bucket-frontend-terminal-ui` for user-facing error UI
- `$bucket-orders-oneclick` for order lifecycle flows
- `$bucket-testing` for Vitest coverage

## Architecture Rules

- Keep `src/server/services/*` transport-agnostic. Do not throw `TRPCError` there.
- Treat `domain` plus `reason` as the machine contract. `code` is derived convenience only.
- Render `user.message` in the UI. Do not expose raw provider, upstream, stack, or debug strings.
- Log internal debug on the server once via the shared adapters instead of ad hoc per call site.
- Put structured validation details in `debug.fieldErrors`.
- Normalize unknown failures to `SYSTEM.UNEXPECTED` with `debug.requestId`.
- Remove `err.message` branching from feature logic. The only acceptable legacy regex bridge is in the shared normalizers.

## Core Workflow

1. Run `scripts/audit_error_contracts.sh` to find service-layer `TRPCError`, message branching, and raw error renderers.
2. Open the core files listed in [references/file-map.md](references/file-map.md).
3. If the task adds a new machine reason, update `src/shared/errors/reasons/*` and `src/shared/errors/catalog.ts` first.
4. Keep route files thin and let shared adapters handle logging plus transport mapping.
5. Update client logic to use `normalizeAppError()`, `createClientAppError()`, or `presentAppError()` instead of parsing text.
6. Update tests to assert `machine.domain`, `machine.reason`, and structured debug fields instead of English wording unless copy is the behavior under test.

## Common Tasks

### Add or change a reason

- Edit the domain reason union in `src/shared/errors/reasons/*.ts`.
- Add the catalog entry in `src/shared/errors/catalog.ts`, including default `userMessage`, retryability, and transport mapping.
- Use `createAppError()` or `createClientAppError()` instead of open-coded object literals unless the file already has a better helper.

### Change server behavior

- Throw `createAppError()` or `createValidationAppError()` from services and server-side route helpers.
- Let `src/server/trpc/init.ts`, `src/server/lib/errors/toTRPCShape.ts`, and `src/server/lib/errors/toHttpResponse.ts` attach request ids, log, and serialize `data.appError`.
- Use `internalDebug` for unsafe context and `debug` for browser-safe fields only.

### Change client behavior

- Normalize unknown transport errors through `src/client/integrations/trpc/appError.ts`.
- Build local-only UI/wallet errors with `createClientAppError()`.
- Pass structured errors through `src/client/ui/state/errorPresenter.ts` before rendering banners or request ids.
- Branch on `appError.machine.domain` and `appError.machine.reason`, never on prose.

### Change validation behavior

- Use one top-level `VALIDATION` app error plus `debug.fieldErrors`.
- Reuse `createFieldError()` where field-level payloads are needed.
- Keep inline form state and banner state driven by the same structured data.

## Verification

Run the narrowest relevant tests first, then broader checks when shared infrastructure changes:

- `pnpm exec tsc --noEmit`
- `pnpm exec lint-staged --diff="HEAD"`
- `pnpm test -- <file>` or `pnpm exec vitest run <file>`
- `pnpm test` when transport or shared client/server helpers changed broadly

## Resources

- [references/file-map.md](references/file-map.md): canonical error architecture touchpoints
- [references/playbooks.md](references/playbooks.md): end-to-end change recipes for common slices
- `scripts/audit_error_contracts.sh`: repo scan for legacy/message-based coupling
