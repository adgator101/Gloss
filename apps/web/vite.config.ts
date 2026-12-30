import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite';
import deployment from './vercel.json' with { type: 'json' };
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { handleDrive } from './server/driveApi.ts';

function api(server: ViteDevServer | PreviewServer) {
  const env = loadEnv(server.config.mode, server.config.root, ['GLOSS_', 'GOOGLE_']);
  server.middlewares.use((req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/drive') return next();
    void handleDrive(req, res, env);
  });
}

export default defineConfig({
  preview: {
    headers: Object.fromEntries(
      deployment.headers[0].headers.map(({ key, value }) => [key, value]),
    ),
  },
  plugins: [
    react(),
    tailwindcss(),
    { name: 'gloss-api', configureServer: api, configurePreviewServer: api },
  ],
});
