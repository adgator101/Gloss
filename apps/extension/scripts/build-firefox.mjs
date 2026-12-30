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
// Strip Chromium-only fields if ever present in local dev manifests.
delete manifest.key;
delete manifest.oauth2;

// Keep "identity" for cross-browser Google OAuth; drop Chromium-only "offscreen".
manifest.permissions = (manifest.permissions ?? []).filter((p) => p !== 'offscreen');

manifest.background = {
  scripts: ['background.js'],
  type: 'module',
};

manifest.browser_specific_settings = {
  gecko: {
    id: 'gloss@adgator101.github.io',
    // Firefox 140+ provides the built-in data_collection_permissions consent UI.
    strict_min_version: '140.0',
    // Core lookups require no account or tracking. Google Sign-In & Drive appDataFolder
    // sync are strictly opt-in. Review before AMO submission whether synced sourceUrl /
    // contextSentence fields warrant adding "browsingActivity" or "websiteContent", or
    // whether user-triggered dictionary lookups affect classification.
    data_collection_permissions: {
      required: ['none'],
      optional: ['authenticationInfo', 'personallyIdentifyingInfo'],
    },
  },
};

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log('Built Firefox extension in dist-firefox/');
