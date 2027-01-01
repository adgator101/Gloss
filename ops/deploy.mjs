import { setTimeout as sleep } from 'node:timers/promises';

export function deploymentTarget(env) {
  const origin = new URL(env.GLOSS_STUDIO_ORIGIN);
  const hook = new URL(env.RENDER_DEPLOY_HOOK);
  const revision = env.GITHUB_SHA;
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== env.GLOSS_STUDIO_ORIGIN ||
    hook.origin !== 'https://api.render.com' ||
    !/^\/deploy\/[a-zA-Z0-9_-]+$/.test(hook.pathname) ||
    hook.hash ||
    hook.username ||
    hook.password ||
    !hook.searchParams.get('key') ||
    !/^[0-9a-f]{40}$/.test(revision)
  )
    throw Error();
  hook.searchParams.set('ref', revision);
  return { origin, hook, revision };
}

export async function verifySignIn(origin, request = fetch) {
  const response = await request(new URL('/v1/auth/google/start', origin), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { Origin: origin.origin, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw Error();
  const flow = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('__Host-gloss-api-login='));
  const attributes =
    flow
      ?.split(';')
      .slice(1)
      .map((attribute) => attribute.trim().toLowerCase()) ?? [];
  const target = new URL((await response.json()).url);
  const params = target.searchParams;
  if (
    target.origin !== 'https://accounts.google.com' ||
    target.pathname !== '/o/oauth2/v2/auth' ||
    target.username ||
    target.password ||
    target.hash ||
    params.get('response_type') !== 'code' ||
    !params.get('client_id') ||
    params.get('redirect_uri') !== origin.origin + '/v1/auth/google/callback' ||
    params.get('code_challenge_method') !== 'S256' ||
    !['code_challenge', 'nonce', 'state'].every((field) => params.get(field)) ||
    !['secure', 'httponly', 'path=/', 'samesite=lax'].every((field) =>
      attributes.includes(field),
    ) ||
    attributes.some((field) => field.startsWith('domain='))
  )
    throw Error();
}

export async function deploy(env, request = fetch, wait = sleep) {
  const { origin, hook, revision } = deploymentTarget(env);
  const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(15000) });
  const result = await request(hook, { ...options(), method: 'POST' });
  if (!result.ok) throw Error();
  for (let n = 0; n < 60; n++) {
    await wait(10000);
    const health = await request(new URL('/v1/health', origin), options()).catch(() => null);
    if (!health?.ok || health.headers.get('X-Gloss-Release') !== revision) continue;
    const data = await health.json();
    if (
      !data.ok ||
      !['auth', 'libraryPages', 'accountInvites', 'managedWordbooks'].every(
        (flag) => data.features?.[flag],
      )
    )
      throw Error();
    const page = await request(new URL('/account', origin), options());
    if (
      !page.ok ||
      !page.headers.get('content-type')?.includes('text/html') ||
      !page.headers.get('content-security-policy')?.includes("frame-ancestors 'none'") ||
      !page.headers.has('strict-transport-security') ||
      page.headers.get('x-content-type-options') !== 'nosniff' ||
      !page.headers.has('permissions-policy') ||
      !page.headers.has('referrer-policy')
    )
      throw Error();
    await verifySignIn(origin, request);
    console.log(
      'Confirmed Studio, OAuth initiation, sync capabilities and security headers for ' + revision,
    );
    return;
  }
  throw Error();
}

if (import.meta.main)
  deploy(process.env).catch(() => {
    console.error('Deployment could not be verified. Check the service and migration logs.');
    process.exitCode = 1;
  });
