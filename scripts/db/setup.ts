import { execSync } from 'node:child_process'

execSync('pnpm db:create', { stdio: 'inherit' })
execSync('pnpm db:migrate', { stdio: 'inherit' })
