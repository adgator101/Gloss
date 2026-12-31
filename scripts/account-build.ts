// Production account builds never fall back to browser persistence.
// Only the explicitly isolated beta test target exercises the old offline path.
const raw = process.env.GLOSS_STUDIO_ORIGIN;
const offline = process.env.GLOSS_OFFLINE_TEST === '1';
if (raw) {
  const url = new URL(raw);
  const local =
    (process.env.GLOSS_LOCAL_BUILD === '1' && raw === 'http://localhost:5173') ||
    (process.env.GLOSS_TEST_DATABASE === '1' && raw === 'http://127.0.0.1:4396');
  if (
    offline ||
    url.origin !== raw ||
    (!local && url.protocol !== 'https:') ||
    url.hostname.includes('*')
  )
    throw new Error('Use a single exact HTTPS Studio origin.');
}
export const accountBuild = {
  __GLOSS_DIAGNOSTICS__: JSON.stringify(process.env.GLOSS_DIAGNOSTICS === '1' && !offline),
  __GLOSS_STUDIO_ORIGIN__: JSON.stringify(offline ? null : (raw ?? '')),
};
