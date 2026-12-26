const path = require('path')
const isMp = Boolean(process.env.UNI_PLATFORM && process.env.UNI_PLATFORM !== 'h5')

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    path.resolve(__dirname, 'index.html'),
    path.resolve(__dirname, 'src/**/*.{vue,js,ts,jsx,tsx}'),
  ],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--cm-canvas)',
        surface: 'var(--cm-card)',
        subtle: 'var(--cm-subtle)',
        accent: 'var(--cm-accent)',
        celadon: 'var(--cm-celadon)',
        ink: 'var(--cm-ink)',
        'ink-2': 'var(--cm-ink-2)',
        muted: 'var(--cm-muted)',
        line: 'var(--cm-border)',
      },
      borderRadius: {
        card: '18px',
      },
    },
  },
  corePlugins: {
    preflight: !isMp,
  },
}
