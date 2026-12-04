import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// The React refresh preamble is an inline script, which the production CSP forbids.
const devCsp = (): Plugin => ({
  name: 'openterm-dev-csp',
  apply: 'serve',
  transformIndexHtml: (html) => html
    .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
    .replace('ws://localhost:5199', 'ws://localhost:5199 ws://localhost:3000 ws://127.0.0.1:3000'),
});

export default defineConfig({
  base: './',
  plugins: [react(), devCsp()],
  resolve: {
    alias: [
      { find: /^@meridian\/charts$/, replacement: fileURLToPath(new URL('./packages/meridian-charts/src/index.ts', import.meta.url)) },
      { find: /^@meridian\/charts\/(.*)$/, replacement: fileURLToPath(new URL('./packages/meridian-charts/src/', import.meta.url)) + '$1' },
    ],
  },
  server: {
    port: 5199,
    strictPort: true,
    proxy: process.env.VITE_OPENTERM_WEB_PREVIEW === '1'
      ? {
          '/web-preview/ws': { target: 'http://127.0.0.1:3001', ws: true, rewrite: () => '/ws' },
          '/web-preview/session': { target: 'http://127.0.0.1:3001', rewrite: () => '/session' },
        }
      : undefined,
  },
  // The Pine runtime worker loads PineTS with a dynamic import, which classic workers cannot do.
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
});
