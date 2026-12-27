import { accountBuild } from '../../scripts/account-build.ts';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';

// Builds src/content.tsx into a single self-contained IIFE (dist/content.js).
// Zero dynamic imports, zero web_accessible_resources required — works inside
// sandboxed srcdoc/blob iframes and strict-CSP pages.
export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  define: {
    ...accountBuild,
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    cssCodeSplit: false,
    lib: {
      entry: 'src/content.tsx',
      name: 'GlossContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
  },
});
