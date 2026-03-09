# Playbooks

## Add a new app error reason

1. Add the reason to the correct file in `src/shared/errors/reasons/`.
2. Add the catalog entry in `src/shared/errors/catalog.ts`.
3. Decide retryability and default transport metadata there instead of at each call site.
4. Update any helper types that narrow the allowed reason set.
5. Add or update tests that assert the new machine reason.

## Migrate a server flow

1. Replace service-layer `TRPCError` with `createAppError()` or `createValidationAppError()`.
2. Keep transport-specific mapping out of the service.
3. Preserve request ids by letting the shared normalizers and adapters attach context.
4. Put unsafe context in `internalDebug`, not `debug`.
5. Verify the router or route handler returns `data.appError` through the shared adapter.

## Migrate a tRPC route

1. Keep the route thin and call the service.
2. If the route needs a local guard error, use `createAppError()` rather than `TRPCError`.
3. Let `src/server/trpc/init.ts` and `src/server/lib/errors/toTRPCShape.ts` normalize and serialize.
4. Test the public shape through the route, not just the service.

## Migrate an HTTP or JSON-RPC route

1. Throw or catch structured errors in the route logic.
2. Return `toHttpErrorResponse()` or `toJsonRpcErrorResponse()` from the boundary.
3. Keep status codes or JSON-RPC codes compatible, but attach structured `appError` payloads.
4. Assert request id headers and `error.data.appError` in tests where relevant.

## Migrate client logic

1. Normalize transport failures with `normalizeAppError()`.
2. Convert local-only failures into structured errors with `createClientAppError()`.
3. Branch on `machine.domain` and `machine.reason`.
4. Render `user.message` plus request id, not raw `.message`.
5. Keep any unavoidable fallback parsing inside the shared normalizer only.

## Migrate validation

1. Use a top-level `VALIDATION.FIELD_REQUIRED` or `VALIDATION.FIELD_INVALID` app error.
2. Populate `debug.fieldErrors` with `createFieldError()`.
3. Keep banner copy and field copy sourced from the same structured payload.
4. Assert both the top-level reason and individual field entries in tests.

## Review checklist

- No new `err.message` or regex branching in feature logic
- No new `TRPCError` in `src/server/services/*`
- No raw upstream/provider text rendered in the UI
- `debug.requestId` preserved for server-generated errors
- Public debug payload remains safe
- Tests assert machine reason and structured debug
