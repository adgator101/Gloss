import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));

for (const [name, pkg] of Object.entries(json('package-lock.json').packages)) {
  if (name.includes('node_modules/') && !pkg.link) {
    assert.match(pkg.integrity ?? '', /^sha512-/, `Missing integrity hash for ${name}`);
  }
}

function checkCsp(policy) {
  const directives = policy.split(';').map((line) => line.trim());
  for (const rule of ["script-src 'self'", "object-src 'none'", "base-uri 'none'"]) {
    assert.ok(directives.includes(rule), `Missing CSP rule ${rule}`);
  }
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|script-src-elem/);
}

const web = json('apps/web/vercel.json').headers.find(({ source }) => source === '/(.*)');
const headers = Object.fromEntries(web.headers.map(({ key, value }) => [key, value]));
checkCsp(headers['Content-Security-Policy']);
assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains');
assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
assert.equal(headers['X-Content-Type-Options'], 'nosniff');
assert.equal(headers['Permissions-Policy'], 'microphone=(self), camera=(), geolocation=()');

const landing = json('apps/landing/vercel.json').headers.find(({ source }) => source === '/(.*)');
const landingHeaders = Object.fromEntries(landing.headers.map(({ key, value }) => [key, value]));
checkCsp(landingHeaders['Content-Security-Policy']);
assert.match(landingHeaders['Content-Security-Policy'], /frame-ancestors 'none'/);
assert.equal(landingHeaders['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains');
assert.equal(landingHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
assert.equal(landingHeaders['X-Content-Type-Options'], 'nosniff');

for (const dir of ['dist', 'dist-firefox']) {
  assert.match(read(`apps/extension/${dir}/studio/index.html`), /src="\.\/assets\//);
  const manifest = json(`apps/extension/${dir}/manifest.json`);
  checkCsp(manifest.content_security_policy.extension_pages);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.permissions.includes('offscreen'), dir === 'dist');
  const origin = process.env.GLOSS_STUDIO_ORIGIN;
  if (process.env.GLOSS_OFFLINE_TEST !== '1') {
    assert.ok(!manifest.permissions.includes('identity'));
    if (dir === 'dist-firefox') {
      const consent = manifest.browser_specific_settings.gecko.data_collection_permissions;
      for (const permission of [
        'authenticationInfo',
        'personallyIdentifyingInfo',
        'websiteContent',
        'browsingActivity',
        'searchTerms',
      ])
        assert.ok(
          consent.required.includes(permission),
          'Missing Firefox consent for ' + permission,
        );
      assert.ok(!consent.required.includes('none'));
    }
    assert.doesNotMatch(manifest.content_security_policy.extension_pages, /googleapis\.com/);
  }
  if (origin) {
    const target = new URL(origin);
    assert.equal(target.origin, origin);
    assert.ok(
      target.protocol === 'https:' ||
        (process.env.GLOSS_TEST_DATABASE === '1' && origin === 'http://127.0.0.1:4396') ||
        (process.env.GLOSS_LOCAL_BUILD === '1' && origin === 'http://localhost:5173'),
    );
    assert.deepEqual(manifest.host_permissions, [target.protocol + '//' + target.hostname + '/*']);
    assert.ok(
      manifest.content_security_policy.extension_pages
        .split(';')
        .some((rule) => rule.trim().startsWith('connect-src ') && rule.split(' ').includes(origin)),
    );
  } else assert.ok(!manifest.host_permissions?.length);
}

// Guard the public configuration boundary and check final artifacts, including
// generated JS. Avoid echoing matching text (which might include credentials).
const credentials = /\bsk-(?:proj-)?[\w-]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[\w-]{35}/i;
const clientCredentialNames =
  /\b(?:client_secret|google_client_secret|gloss_session_key|gloss_library_key|gloss_migration_url|database_url|(?:openai|azure_speech|speechace)_api_key)\b/i;
const serverDirs = new Set(['apps/web/server', 'apps/web/api', 'apps/api/src']);
for (const dir of [
  'apps/web/src',
  'apps/web/server',
  'apps/web/api',
  'apps/api/src',
  'apps/landing/src',
  'apps/extension/src',
  'packages/core/src',
  'packages/account/src',
  'packages/backup-ui/src',
  'apps/web/dist',
  'apps/landing/dist',
  'apps/extension/dist',
  'apps/extension/dist-firefox',
]) {
  const isServerDir = serverDirs.has(dir);
  const files = readdirSync(dir, { recursive: true });
  if (dir.endsWith('/dist') || dir.endsWith('/dist-firefox'))
    assert.ok(files.includes('index.html'));
  for (const name of files) {
    if (!/\.(?:[jt]sx?|html|json|css|svg)$/.test(name)) continue;
    const file = join(dir, name);
    const body = read(file);
    assert.ok(!credentials.test(body), `Possible credential in ${file}`);
    if (dir.endsWith('/dist') || dir.endsWith('/dist-firefox')) {
      assert.ok(
        !/local\/session\/friend|local\/link|npm run dev:login|#local=/.test(body),
        `Local test login in ${file}`,
      );
    }
    if (!isServerDir) {
      assert.ok(!clientCredentialNames.test(body), `Server credential identifier in ${file}`);
    }
    if (dir.endsWith('/src') && !isServerDir) {
      assert.ok(!/\blocalStorage\b/.test(body), `Local storage in ${file}`);
      assert.ok(!body.includes('dangerouslySetInnerHTML'), `Unsafe HTML in ${file}`);
      const source =
        dir === 'apps/extension/src'
          ? body.replaceAll(/import\.meta\.env\.VITE_GOOGLE_CLIENT_ID\b/g, '')
          : body;
      assert.ok(
        !/import\.meta\.env|process\.env/.test(source),
        `Unapproved public environment access in ${file}`,
      );
      if (dir === 'packages/core/src')
        assert.ok(!/\bchrome\./.test(body), `Browser dependency in ${file}`);
    }
    if (name.endsWith('.html')) {
      for (const tag of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        assert.ok(
          !tag[2].trim() && /\bsrc="\/?[\w.-]+(?:\/[\w.-]+)*"/.test(tag[1]),
          `Inline or external script in ${file}`,
        );
      }
    }
  }
}
console.log(
  'Lockfile hashes, shared core, production headers, extension manifests and bundle checks passed.',
);
