import { readFileSync, writeFileSync } from 'node:fs';
import { accountBuild } from '../../../scripts/account-build.ts';
const origin = JSON.parse(accountBuild.__GLOSS_STUDIO_ORIGIN__);
if (origin !== null) {
  const path = 'dist/manifest.json';
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.permissions = manifest.permissions.filter((permission) => permission !== 'identity');
  manifest.content_security_policy.extension_pages =
    manifest.content_security_policy.extension_pages.replace(
      ' https://www.googleapis.com https://oauth2.googleapis.com',
      '',
    );
  if (origin) {
    const url = new URL(origin);
    manifest.host_permissions = [url.protocol + '//' + url.hostname + '/*'];
    manifest.content_security_policy.extension_pages =
      manifest.content_security_policy.extension_pages.replace(
        "connect-src 'self'",
        "connect-src 'self' " + origin,
      );
  }
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
}
