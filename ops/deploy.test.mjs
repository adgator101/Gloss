import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deploy } from './deploy.mjs';

const env = {
  GITHUB_SHA: 'a'.repeat(40),
  GLOSS_STUDIO_ORIGIN: 'https://studio.example.test',
  RENDER_DEPLOY_HOOK: 'https://api.render.com/deploy/test?key=fixture',
};
test('release waits for its exact revision then requires auth and headers', async () => {
  let checks = 0;
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('ref'), env.GITHUB_SHA);
      return new Response();
    }
    if (url.pathname === '/v1/health')
      return Response.json(
        { ok: true, features: { auth: true, libraryPages: true, accountInvites: true } },
        { headers: { 'X-Gloss-Release': ++checks > 1 ? env.GITHUB_SHA : 'old' } },
      );
    assert.equal(url.pathname, '/account');
    return new Response('Studio', {
      headers: {
        'content-type': 'text/html',
        'content-security-policy': "frame-ancestors 'none'",
        'strict-transport-security': 'max-age=31536000',
        'x-content-type-options': 'nosniff',
        'permissions-policy': 'camera=()',
        'referrer-policy': 'no-referrer',
      },
    });
  };
  await deploy(env, request, async () => {});
  assert.equal(checks, 2);
  await assert.rejects(
    deploy({ ...env, RENDER_DEPLOY_HOOK: 'https://wrong.example.test/' }, request, async () => {}),
  );
  await assert.rejects(
    deploy(
      env,
      async (url, options) =>
        url.pathname === '/account' ? new Response() : request(url, options),
      async () => {},
    ),
  );
});
