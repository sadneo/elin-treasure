import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Content-Security-Policy for the production build: the page can only talk to its own origin,
// so screenshots can't leave the browser. (Not in dev: Vite's HMR needs websockets/inline code.)
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspPlugin = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: html => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
});

export default defineConfig({
  base: './',
  plugins: [cspPlugin()],
  worker: { format: 'es' },
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { testTimeout: 30000 },
});
