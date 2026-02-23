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
        sans: ['Roboto', 'Verdana', 'Arial', 'sans-serif'],
        slab: ['Roboto Slab', 'Roboto', 'Verdana', 'Arial', 'sans-serif'],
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
        t9: ['11px', { lineHeight: '14px' }],
        t10: ['12px', { lineHeight: '16px' }],
        t11: ['13px', { lineHeight: '18px' }],
        t12: ['14px', { lineHeight: '18px' }],
        t13: ['15px', { lineHeight: '20px' }],
        t14: ['16px', { lineHeight: '20px' }],
      },
    },
  },
} satisfies Config
