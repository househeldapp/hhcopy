/**
 * Build-time Tailwind for the landing site. This config was moved verbatim out
 * of the inline `tailwind.config = {...}` in landing/base.html, which the Play
 * CDN (cdn.tailwindcss.com → 3.4.17) used to compile in the browser on every
 * page load — the page painted nothing until that third-party script arrived.
 *
 * Pinned to 3.4.17, the exact version the CDN was serving, so the compiled
 * output is the same CSS the page was already getting.
 *
 * ★ NOT minified, on purpose. `--minify` rewrites colours from
 * `rgb(235 173 37 / 0.25)` to `rgba(235,173,37,.25)`, and Chrome blends the two
 * forms 1–3 levels apart on every translucent fill and shadow — measured
 * pixel-diffing the CDN render against this one. Unminified is pixel-identical
 * on desktop. whitenoise serves it compressed, so the size cost is small.
 *
 * ★ Edit a template's classes → run `make css` and commit static/landing/site.css.
 * apps/landing/tests/test_landing_css.py fails if a template uses a class the
 * compiled file doesn't contain.
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['../apps/**/templates/**/*.html', '../templates/**/*.html'],
  theme: {
    extend: {
      // From the brand kit: monochromatic blue primary + tetradic accents.
      colors: {
        bluedeep: '#0e3b9c', // deepest blue (headlines, strong CTAs)
        primary: '#2563EB', // brand primary
        primarylight: '#6b95f1', // mid blue
        bluesky: '#becceb', // lightest blue (pastel backgrounds)
        accent: '#eb2563', // pink (tetradic)
        secondary: '#ebad25', // gold (tetradic)
        lime: '#25eb4a', // green (tetradic)
        magenta: '#eb25c6', // magenta (tetradic)
        cream: '#FFF7E6', // approachable warm background
        butter: '#FFE88A', // soft yellow accent
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui'],
        display: ['Inter', 'ui-sans-serif', 'system-ui'],
      },
      letterSpacing: {
        tightest: '-0.04em',
      },
    },
  },
};
