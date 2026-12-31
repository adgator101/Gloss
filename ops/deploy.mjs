import { setTimeout as sleep } from 'node:timers/promises';

export async function deploy(env, request = fetch, wait = sleep) {
  const origin = new URL(env.GLOSS_STUDIO_ORIGIN);
  const hook = new URL(env.RENDER_DEPLOY_HOOK);
  const revision = env.GITHUB_SHA;
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== env.GLOSS_STUDIO_ORIGIN ||
    hook.origin !== 'https://api.render.com' ||
    !hook.pathname.startsWith('/deploy/') ||
    hook.username ||
    hook.password ||
    !hook.searchParams.get('key') ||
    !/^[0-9a-f]{40}$/.test(revision)
  )
    throw Error();
  hook.searchParams.set('ref', revision);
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
      !['auth', 'libraryPages', 'accountInvites'].every((flag) => data.features?.[flag])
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
    console.log(
      'Confirmed Studio, OAuth configuration, sync capabilities and security headers for ' +
        revision,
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
