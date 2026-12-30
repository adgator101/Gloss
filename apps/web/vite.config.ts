import { accountBuild } from '../../scripts/account-build.ts';
import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite';
import deployment from './vercel.json' with { type: 'json' };
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { handleDrive } from './server/driveApi.ts';

function api(server: ViteDevServer | PreviewServer) {
  if (process.env.GLOSS_OFFLINE_TEST !== '1') return;
  const env = loadEnv(server.config.mode, server.config.root, ['GLOSS_', 'GOOGLE_']);
  server.middlewares.use((req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/drive') return next();
    void handleDrive(req, res, env);
  });
}

export default defineConfig(({ command }) => ({
  define: { ...accountBuild, __GLOSS_LOCAL_FRIENDS__: JSON.stringify(command === 'serve') },
  server: { proxy: { '/v1': 'http://127.0.0.1:8787' } },
  preview: {
    proxy: { '/v1': 'http://127.0.0.1:8787' },
    headers: Object.fromEntries(
      deployment.headers[0].headers.map(({ key, value }) => [key, value]),
    ),
  },
  plugins: [
    react(),
    tailwindcss(),
    { name: 'gloss-api', configureServer: api, configurePreviewServer: api },
  ],
}));
