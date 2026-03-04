//  @ts-check

import { tanstackConfig } from '@tanstack/eslint-config'
import noUnstableResetEffectDepsRule from './eslint/rules/no-unstable-reset-effect-deps.js'

export default [
  {
    ignores: [
      '.output/**',
      'e2e/**',
      'node_modules/**',
      'playwright/extensions/**',
      'playwright/.user-data-mainnet/**',
      'scripts/e2e/**',
      'test-results/**',
      'tmp/**',
      'eslint/**',
      'eslint.config.js',
      'prettier.config.js',
    ],
  },
  ...tanstackConfig,
  {
    files: ['src/client/**/*.{ts,tsx}'],
    plugins: {
      'bucket-local': {
        rules: {
          'no-unstable-reset-effect-deps': noUnstableResetEffectDepsRule,
        },
      },
    },
    rules: {
      'bucket-local/no-unstable-reset-effect-deps': 'error',
    },
  },
]
