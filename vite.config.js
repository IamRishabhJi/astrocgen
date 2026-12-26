import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures the static build works on GitHub Pages subpaths,
  // Cloudflare Pages, Netlify, Vercel, or any static file host.
  base: './',
  optimizeDeps: {
    include: ['@kuntay/swisseph'],
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});
