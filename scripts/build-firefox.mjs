import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const srcDir = 'dist';
const outDir = 'dist-firefox';

// Clone the Chromium build into dist-firefox/ and drop Chromium-only offscreen files.
rmSync(outDir, { recursive: true, force: true });
cpSync(srcDir, outDir, { recursive: true });
rmSync(join(outDir, 'offscreen.html'), { force: true });
rmSync(join(outDir, 'offscreen.js'), { force: true });

// Transform manifest.json for Firefox MV3 compatibility.
const manifestPath = join(outDir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

delete manifest.minimum_chrome_version;

manifest.permissions = (manifest.permissions ?? []).filter((p) => p !== 'offscreen');

manifest.background = {
  scripts: ['background.js'],
  type: 'module',
};

manifest.browser_specific_settings = {
  gecko: {
    id: 'gloss@adgator101.github.io',
    strict_min_version: '121.0',
    data_collection_permissions: {
      required: ['none'],
    },
  },
};

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log('Built Firefox extension in dist-firefox/');
