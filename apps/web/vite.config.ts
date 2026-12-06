import { readFile } from 'node:fs/promises';
import { publicPath, publicResponse } from './server/public-document';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd());
  const apiTarget = env.VITE_DEV_API_PROXY || 'http://localhost:4000';
  const apiUrl = env.VITE_API_URL?.trim() ?? '';
  if (command === 'build' && process.env.VERCEL === '1' && !apiUrl) {
    throw new Error('Set VITE_API_URL to the public HTTPS API origin in Vercel.');
  }
  const api = apiUrl && URL.canParse(apiUrl) ? new URL(apiUrl) : null;
  if (apiUrl && (!api || !['http:', 'https:'].includes(api.protocol) ||
    (apiUrl !== api.origin && apiUrl !== `${api.origin}/`) ||
    (process.env.VERCEL === '1' && api.protocol !== 'https:'))) {
    throw new Error('VITE_API_URL must be a bare HTTP(S) origin. Vercel requires HTTPS.');
  }

  return {
    envPrefix: [],
    define: {
      'import.meta.env.VITE_API_URL': JSON.stringify(api?.origin ?? ''),
      'import.meta.env.VITE_GA_MEASUREMENT_ID': JSON.stringify(env.VITE_GA_MEASUREMENT_ID ?? ''),
      'import.meta.env.VITE_GOOGLE_SITE_VERIFICATION': JSON.stringify(env.VITE_GOOGLE_SITE_VERIFICATION ?? ''),
    },
    cacheDir: process.env.PLAYWRIGHT_VITE_CACHE_DIR,
    plugins: [react(), tailwindcss(), {
      name: 'public-search-document',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const path = (req.url || '/').split('?')[0]!.replace(/\/$/, '') || '/';
          if (req.method !== 'GET' || !req.headers.accept?.includes('text/html') || !publicPath(path)) return next();
          try {
            const shell = await server.transformIndexHtml(path, await readFile(new URL('./index.html', import.meta.url), 'utf8'));
            const result = await publicResponse(path, apiTarget, shell);
            res.writeHead(result.status, Object.fromEntries(result.headers));
            res.end(await result.text());
          } catch { next(); }
        });
      },
    }],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5173,
      strictPort: true,
      // Same-origin in development: no CORS preflights, cookies just work.
      proxy: {
        '/robots.txt': { target: apiTarget, rewrite: () => '/api/v1/seo/robots.txt' },
        '/sitemap.xml': { target: apiTarget, rewrite: () => '/api/v1/seo/sitemap.xml' },
        '/api': { target: apiTarget, changeOrigin: true },
        '/health': { target: apiTarget, changeOrigin: true },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router'],
            query: ['@tanstack/react-query'],
            motion: ['framer-motion'],
          },
        },
      },
    },
  };
});
