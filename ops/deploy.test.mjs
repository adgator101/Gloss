import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deploy, verifySignIn } from './deploy.mjs';

const env = {
  GITHUB_SHA: 'a'.repeat(40),
  GLOSS_STUDIO_ORIGIN: 'https://studio.example.test',
  RENDER_DEPLOY_HOOK: 'https://api.render.com/deploy/test?key=fixture',
};
function flow(
  redirect = env.GLOSS_STUDIO_ORIGIN,
  flags = 'Secure; HttpOnly; SameSite=Lax; Path=/',
) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: 'fixture',
    code_challenge_method: 'S256',
    code_challenge: 'example',
    state: 'example',
    nonce: 'example',
    redirect_uri: redirect + '/v1/auth/google/callback',
  });
  return Response.json(
    { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params },
    { headers: { 'Set-Cookie': '__Host-gloss-api-login=fixture; ' + flags } },
  );
}

test('sign-in probe rejects a misrouted callback or a cookie without Secure', async () => {
  const origin = new URL(env.GLOSS_STUDIO_ORIGIN);
  await assert.rejects(verifySignIn(origin, async () => flow('https://other.example.test')));
  await assert.rejects(
    verifySignIn(origin, async () => flow(undefined, 'HttpOnly; SameSite=Lax; Path=/')),
  );
});

test('release waits for its exact revision then requires auth and headers', async () => {
  let checks = 0;
  const request = async (url, options) => {
    assert.equal(options.redirect, 'error');
    if (url.pathname === '/v1/auth/google/start') {
      assert.equal(options.headers.Origin, env.GLOSS_STUDIO_ORIGIN);
      assert.equal(options.method, 'POST');
      return flow();
    }
    if (options.method === 'POST') {
      assert.equal(url.searchParams.get('ref'), env.GITHUB_SHA);
      return new Response();
    }
    if (url.pathname === '/v1/health')
      return Response.json(
        {
          ok: true,
          features: {
            auth: true,
            libraryPages: true,
            accountInvites: true,
            managedWordbooks: true,
          },
        },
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
