import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // Empty prefix = load every var from .env*, not just VITE_-prefixed ones.
  // This object is used ONLY inside the dev-server proxy below (Node-side,
  // never bundled) — never pass it to `define` or anything client-reachable,
  // or the credential ends up in the shipped JS exactly like a VITE_ var would.
  const nodeEnv = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      proxy: {
        // Dev-time equivalent of docker-nginx.conf's /jsoncargo-api/ location:
        // the browser calls this relative path, and the credential is attached
        // here, server-side in the Vite dev-server process, never shipped to
        // the browser. See src/features/tracking/api/jsoncargo-client.ts.
        //
        // MUST be https, not the http:// the docs state: api.jsoncargo.com
        // 308-redirects http -> https, and following that redirect drops the
        // injected x-api-key header (confirmed against the real API — the
        // documented base URL is wrong).
        '/jsoncargo-api': {
          target: 'https://api.jsoncargo.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/jsoncargo-api/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              const apiKey = nodeEnv.JSONCARGO_API_KEY;
              if (apiKey) proxyReq.setHeader('x-api-key', apiKey);
            });
          },
        },
      },
    },
    test: {
      environment: 'happy-dom',
      setupFiles: ['./vitest.setup.ts'],
      globals: false,
    },
  };
});
