import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--terminal-ink) / <alpha-value>)',
        paper: 'rgb(var(--terminal-paper) / <alpha-value>)',
        muted: 'rgb(var(--terminal-muted) / <alpha-value>)',
      },
      fontFamily: {
        mono: [
          'Courier New',
          'Courier',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'Liberation Mono',
          'monospace',
        ],
      },
      fontSize: {
        t9: ['9px', { lineHeight: '12px' }],
        t10: ['10px', { lineHeight: '14px' }],
        t11: ['11px', { lineHeight: '16px' }],
        t12: ['12px', { lineHeight: '16px' }],
      },
    },
  },
} satisfies Config
