import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: true },
  // three.js alone is ~550 kB minified (~140 kB gzip).
  build: { chunkSizeWarningLimit: 800 },
});
