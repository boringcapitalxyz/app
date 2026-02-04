//  @ts-check

import { tanstackConfig } from '@tanstack/eslint-config'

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
      'eslint.config.js',
      'prettier.config.js',
    ],
  },
  ...tanstackConfig,
]
