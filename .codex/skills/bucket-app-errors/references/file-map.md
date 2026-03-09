# File Map

Use this file to jump straight to the current error architecture instead of rediscovering it from feature code.

## Shared contract

- `src/shared/errors/types.ts`
  Defines `DomainReasonMap`, `MachineReason`, public/internal debug shapes, and field-error payloads.
- `src/shared/errors/reasons/*.ts`
  Holds the domain-specific reason unions. Add new machine reasons here first.
- `src/shared/errors/catalog.ts`
  Maps `domain` and `reason` to safe `userMessage`, retryability, and transport defaults.
- `src/shared/errors/legacy.ts`
  Temporary legacy message inference. Keep fallback logic here, not scattered across features.

## Server normalization and transport

- `src/server/lib/errors/appError.ts`
  `AppError`, `createAppError()`, `createValidationAppError()`, `createFieldError()`, public serialization, and request-context injection.
- `src/server/lib/errors/normalizeUnknownError.ts`
  Central server normalizer for `AppError`, `TRPCError`, `ZodError`, `HTTPError`, wallet/RPC/custom errors, and unexpected failures.
- `src/server/lib/errors/logAppError.ts`
  Logs the internal debug payload once.
- `src/server/lib/errors/toTRPCShape.ts`
  Adds `data.appError` to tRPC responses and maps transport metadata.
- `src/server/lib/errors/toHttpResponse.ts`
  Shared HTTP and JSON-RPC adapters for non-tRPC routes.
- `src/server/trpc/init.ts`
  Main tRPC setup, including auth errors and formatter wiring.

## Client normalization and presentation

- `src/client/integrations/trpc/appError.ts`
  Client normalizer that prefers structured `data.appError` and only falls back to legacy transport text temporarily.
- `src/client/integrations/wallet/appError.ts`
  Wallet-specific client helpers for structured local errors.
- `src/client/ui/state/errorPresenter.ts`
  Presenter for safe UI output, request id display, retryability, and field errors.
- `src/client/ui/components/AppErrorPanel.tsx`
  Shared terminal-style error renderer for structured app errors.

## High-value feature examples

- `src/server/services/orders.ts`
- `src/server/services/orderLifecycle.shared.ts`
- `src/server/services/withdrawFlow.ts`
- `src/server/trpc/routes/deposit.ts`
- `src/server/trpc/routes/intents.ts`
- `src/server/trpc/routes/portfolio.ts`
- `src/client/features/orders/hooks/usePreparedOrderExecution.ts`
- `src/client/features/orders/hooks/usePreparedOrderLifecycle.ts`
- `src/client/features/orders/components/BucketOrderPanel/useBucketOrderStatus.tsx`
- `src/client/features/withdraw/hooks/useWithdrawSubmit.ts`
- `src/client/features/portfolio/components/InvestmentPage.tsx`

## Test anchors

- `src/server/lib/errors/toTRPCShape.test.ts`
- `src/server/lib/errors/toHttpResponse.test.ts`
- `src/server/trpc/routes/*.errors.test.ts`
- `src/server/trpc/routes/auth.nep413.test.ts`
- `src/server/services/*.test.ts`
- `src/client/features/orders/hooks/*.test.tsx`
- `src/client/integrations/wallet/chains/near/useNearChain.test.tsx`

## Useful searches

- `rg -n "createAppError|createValidationAppError|createFieldError" src`
- `rg -n "normalizeAppError|presentAppError|createClientAppError" src/client`
- `rg -n "machine\\.domain|machine\\.reason|fieldErrors" src`
- `rg -n "inferLegacyMachineFromMessage|normalizeUnknownError" src`
