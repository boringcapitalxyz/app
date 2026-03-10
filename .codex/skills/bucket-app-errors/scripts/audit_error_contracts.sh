#!/usr/bin/env bash

set -euo pipefail

ROOT="${1:-.}"
cd "$ROOT"

run_scan() {
  local title="$1"
  shift

  printf '\n== %s ==\n' "$title"
  if "$@"; then
    :
  else
    printf '(no matches)\n'
  fi
}

run_scan \
  "service-layer TRPCError usage" \
  rg -n "TRPCError" src/server/services

run_scan \
  "message branching outside shared fallbacks" \
  rg -n \
    --glob '!src/shared/errors/legacy.ts' \
    --glob '!src/server/lib/errors/normalizeUnknownError.ts' \
    --glob '!src/client/integrations/trpc/appError.ts' \
    "(err|error|query\\.error|mutation\\.error)\\.message" \
    src

run_scan \
  "raw query or mutation error.message rendering" \
  rg -n \
    "query\\.error\\.message|mutation\\.error\\.message" \
    src/client src/routes

run_scan \
  "client string-only error state" \
  rg -n \
    "const \\[[^]]*(Error|Issue)[^]]*\\]\\s*=\\s*useState<string \\| null>" \
    src/client

run_scan \
  "client string-only error props" \
  rg -n \
    "errorMessage\\??:\\s*string( \\| null)?|error\\??:\\s*string( \\| null)?" \
    src/client/features src/client/ui

run_scan \
  "service-layer provider parsing outside adapters" \
  rg -n \
    "getError(Name|Details|Message)\\(|(err|error)\\.details" \
    src/server/services

run_scan \
  "legacy English text probes" \
  rg -n \
    "no liquidity|quote expired|already in progress|user rejected|rate-?limited|order not found" \
    src

run_scan \
  "legacy bridge entry points" \
  rg -n "inferLegacyMachineFromMessage|normalizeUnknownError|normalizeAppError" src
