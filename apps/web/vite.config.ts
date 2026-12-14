import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      // SPA-Modus: alle Routen fallen auf index.html zurück, die API läuft getrennt unter /api.
      adapter: adapter({ fallback: 'index.html' }),
      alias: { $lib: 'src/lib' },
    }),
  ],
  // API_PROXY_TARGET: der E2E-Test startet eine eigene API auf einem anderen Port
  server: { proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000' } },
});
