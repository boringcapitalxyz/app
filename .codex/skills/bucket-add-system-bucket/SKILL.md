---
name: bucket-add-system-bucket
description: Add or update system-owned bucket templates directly in the Bucket app Postgres database with an idempotent script (without editing migrations). Use when a request asks to add or update a front-page bucket shown on `/buckets` via `owner_account_id = system`.
---

# Bucket Add System Bucket

## Overview

Use this skill to insert or update system bucket rows across `buckets`, `bucket_versions`, `bucket_version_components`, and `bucket_version_benchmarks` with a single reusable script.

## Inputs

Collect these values before running the script:

- `id`: lower-hyphen bucket slug (for URL path)
- `name`
- `description` (default: empty string)
- `riskTag` (for example: `medium`, `custom`)
- `version` (default: `1`)
- `benchmarkIds` CSV (default: `bitcoin,sp500,gold`)
- `components` as JSON array of canonical asset IDs only:
  - format: `[{ "assetId": "<canonical-id>", "weightBps": <int> }]`
  - weights must sum to `10000`

## Workflow

1. Build the components JSON using canonical IDs only.
2. Run dry-run first (no writes):
   ```bash
   pnpm exec tsx .codex/skills/bucket-add-system-bucket/scripts/upsert-system-bucket.ts \
     --id <bucket-id> \
     --name "<bucket name>" \
     --risk-tag <risk-tag> \
     --description "<description>" \
     --benchmark-ids "bitcoin,sp500,gold" \
     --version 1 \
     --components-json '[{"assetId":"nep141:zec.omft.near","weightBps":5000},{"assetId":"nep141:wrap.near","weightBps":5000}]'
   ```
3. Apply the change:
   ```bash
   pnpm exec tsx .codex/skills/bucket-add-system-bucket/scripts/upsert-system-bucket.ts \
     --id <bucket-id> \
     --name "<bucket name>" \
     --risk-tag <risk-tag> \
     --description "<description>" \
     --benchmark-ids "bitcoin,sp500,gold" \
     --version 1 \
     --components-json '<same-json>' \
     --apply
   ```
4. Verify in DB (optional):
   ```sql
   select id, owner_account_id from buckets where id = '<bucket-id>';
   select bucket_id, version, name, risk_tag from bucket_versions where bucket_id = '<bucket-id>';
   select bucket_id, version, asset_id, weight_bps, sort_order from bucket_version_components where bucket_id = '<bucket-id>' and version = 1 order by sort_order;
   ```

## Script Contract

`scripts/upsert-system-bucket.ts` enforces:

- dry-run by default; writes only with `--apply`
- idempotent upsert for bucket + selected version
- delete-and-replace for components and benchmarks for target version
- conflict safety: fail if an existing bucket is not owned by `system`
- canonical asset ID check:
  - reject 1Click alias IDs (`1cs_v1:*`)
  - reject IDs that canonicalize to a different canonical ID

## Output

After running:

- report dry-run/apply mode
- report whether bucket existed and whether version existed
- report written component and benchmark counts
