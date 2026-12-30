import { accountBuild } from '../../scripts/account-build.ts';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';

// Builds the extension popup (index.html) and MV3 background service worker (background.js).
// The content script is built separately as a self-contained IIFE via vite.content.config.ts
// so it executes reliably in strict-CSP pages and sandboxed iframes (no dynamic import()).
export default defineConfig({
  define: accountBuild,
  plugins: [react(), tailwindcss(), babel({ presets: [reactCompilerPreset()] })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: 'index.html',
        background: 'src/services/background.ts',
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'background') return 'background.js';
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
