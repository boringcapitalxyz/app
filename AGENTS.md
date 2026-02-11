All UI must follow the black/white monospace terminal design system (Courier mono, 1px borders, small text, no shadows/gradients) using Tailwind tokens (`ink/paper/muted`) and the shared `t-*` classes in `src/styles.css`.

- ensure `lint-staged` passes
- ensure `tsc --noEmit` passes

`pnpm dev` runs `scripts/dev.sh`, which:

- Picks a deterministic dev port (md5 hash of the current directory) and writes it to `tmp/dev.port`
- Writes the dev PID to `tmp/dev.pid`
- Writes dev logs to `tmp/dev.log` (and tails it)

- use conventional commit messages
