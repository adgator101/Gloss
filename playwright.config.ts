import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const port = 4397;
const baseURL = `http://127.0.0.1:${port}`;
const localChrome = '/usr/bin/google-chrome-stable';
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (!process.env.CI && existsSync(localChrome) ? localChrome : undefined);

export default defineConfig({
  testDir: './e2e',
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    locale: 'en-US',
    timezoneId: 'Asia/Kathmandu',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 820 },
    launchOptions: { executablePath, chromiumSandbox: !process.env.CI },
  },
  webServer: [
    {
      command: `npm run preview --workspace @gloss/web -- --host 127.0.0.1 --port ${port} --strictPort`,
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      command:
        'npm run preview --workspace @gloss/landing -- --host 127.0.0.1 --port 4398 --strictPort',
      url: 'http://127.0.0.1:4398',
      reuseExistingServer: false,
    },
  ],
});
