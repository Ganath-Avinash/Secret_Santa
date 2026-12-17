/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--ink) / <alpha-value>)',
        snow: 'rgb(var(--snow) / <alpha-value>)',
        accent: 'rgb(var(--accent) / <alpha-value>)',
        go: 'rgb(var(--go) / <alpha-value>)',
        night: 'rgb(var(--night-top) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Archivo Variable"', 'Archivo', 'system-ui', 'sans-serif'],
        body: ['"Figtree Variable"', 'Figtree', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      spacing: { px4: '4px' },
      borderRadius: { pixel: '4px' },
    },
  },
  plugins: [],
};
