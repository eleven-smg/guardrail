import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The app is a static SPA: it talks to Soroban RPC directly, so it can be hosted
// on any static host (GitHub Pages) with no server dependency.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  define: {
    global: 'globalThis',
  },
  resolve: {
    alias: {
      buffer: 'buffer',
    },
  },
  optimizeDeps: {
    esbuildOptions: { define: { global: 'globalThis' } },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
  },
});
