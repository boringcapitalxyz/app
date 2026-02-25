All UI must follow the black/white monospace terminal design system (Courier mono, 1px borders, small text, no shadows/gradients) using Tailwind tokens (`ink/paper/muted`) and the shared `t-*` classes in `src/styles.css`.

- Do not repurpose shared terminal primitives (for example `--terminal-ink`, `--terminal-muted`) for feature themes. Keep global token semantics stable; add opt-in feature-specific tokens/classes instead.
- Preserve native disclosure affordances for `<summary>` (keep `display: list-item`), or provide an explicit chevron + state indicator if custom styling is required.
- Do not add runtime external font dependencies (for example Google Fonts CDN links). Use Courier/system monospace or self-hosted local assets only.

- ensure `lint-staged` passes
- ensure `tsc --noEmit` passes

`pnpm dev` runs `scripts/dev.sh`, which:

- Picks a deterministic dev port (md5 hash of the current directory) and writes it to `tmp/dev.port`
- Writes the dev PID to `tmp/dev.pid`
- Writes dev logs to `tmp/dev.log` (and tails it)

- use conventional commit messages
