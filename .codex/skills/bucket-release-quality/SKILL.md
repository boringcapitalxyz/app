---
name: bucket-release-quality
description: 'Quality gates and release workflow for the Bucket app: lint/format, TypeScript checks, conventional commits, semantic-release + changelog. Use when preparing PRs, cutting releases, or adjusting repo hygiene.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Release + Quality

## Scope

Use this skill for:

- Keeping the repo compliant with formatting/lint rules
- Preparing changes for merge
- Writing conventional commit messages
- Understanding how releases + changelog are generated

## Quality gates

Before merge/release, ensure:

```bash
pnpm check
pnpm test
pnpm exec tsc --noEmit
```

Notes:

- Pre-commit runs `lint-staged` (see `.husky/pre-commit`).
- `pnpm check` runs prettier + eslint fixes.

## Conventional commits

Use conventional commit prefixes so semantic-release can version correctly:

- `feat:` → minor
- `fix:` → patch
- `chore:` / `docs:` / `test:` → typically no release (depends on config)
- `feat!:` or `fix!:` / `BREAKING CHANGE:` → major

## Release automation

- Release config: `.releaserc.json`
- semantic-release runs on `main`
- Tags formatted as `v<version>`
- Changelog written to `CHANGELOG.md`

## Discovery questions (multiple choice)

**1) What kind of change is this?**

- A) New feature (user-visible)
- B) Bug fix
- C) Refactor (no behavior change)
- D) Docs only
- E) Build/CI tooling

**2) Is it breaking?**

- A) No
- B) Yes (API/schema behavior)
- C) Unsure (needs compatibility plan)

**3) What needs to run in CI?**

- A) Lint/format only
- B) Lint + unit tests
- C) Include e2e

## Guardrails

- Don’t commit secrets (env files with real keys).
- Don’t bypass lint-staged; fix the underlying lint/format issues.
- If you change DB write paths, update `docs/mutations-and-db.md`.

## Output contract

When asked to “prepare for release/PR”, deliver:

- The recommended conventional commit message(s)
- The exact commands to run for verification
- Any notes about migrations/backfills and rollout risk
