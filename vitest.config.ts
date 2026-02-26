import { URL, fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import viteReact from '@vitejs/plugin-react'
import viteTsConfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    viteTsConfigPaths({
      projects: ['./tsconfig.json'],
    }),
    viteReact(),
  ],
  test: {
    environment: 'jsdom',
    passWithNoTests: true,
    setupFiles: ['./vitest.setup.ts'],
    exclude: [...configDefaults.exclude, '**/e2e/**', '**/e2e-db/**'],
    minWorkers: 1,
    maxWorkers: 2,
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
})
