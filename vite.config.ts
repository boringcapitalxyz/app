import { URL, fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import viteTsConfigPaths from 'vite-tsconfig-paths'

import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import type { ResolvedConfig } from 'vite'

function setDevPortEnv() {
  return {
    name: 'bucket:set-dev-port-env',
    configResolved(resolved: ResolvedConfig) {
      const port = resolved.server.port
      if (!port) return
      if (process.env.PORT) return
      process.env.PORT = String(port)
    },
  } as const
}

const config = defineConfig({
  define: {
    global: 'globalThis',
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@assets': fileURLToPath(new URL('./assets', import.meta.url)),
    },
  },
  plugins: [
    devtools(),
    nitro(),
    setDevPortEnv(),
    // this is the plugin that enables path aliases
    viteTsConfigPaths({
      projects: ['./tsconfig.json'],
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
  server: {
    allowedHosts: ['*'],
  },
})

export default config
