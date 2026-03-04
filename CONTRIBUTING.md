# Contributing to boring-capital

Thanks for contributing.

## Development setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Create local environment file:
   ```bash
   cp .env.example .env
   ```
3. (Optional) prepare local database:
   ```bash
   pnpm db:setup
   ```
4. Start development server:
   ```bash
   pnpm dev
   ```

## Branching and commits

- Use focused branches.
- Use conventional commits (examples: `feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`).
- Keep pull requests small and reviewable.

## Required checks before pull request

Run all checks locally:

```bash
pnpm check
pnpm exec tsc --noEmit
pnpm test
pnpm build
pnpm test:e2e
```

## Pull request expectations

- Explain what changed and why.
- Include screenshots for UI changes when relevant.
- Mention any environment variable or deployment impact.
- Update docs for behavior/config changes.

## Reporting security issues

Please do not open public issues for vulnerabilities. See `SECURITY.md`.
