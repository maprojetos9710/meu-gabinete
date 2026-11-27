import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: { colors: { gabinete: '#176B5B' } } },
  plugins: [],
} satisfies Config
