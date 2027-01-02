import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const profiles = {
  primary: ['local-workstation', 'local@gloss.test'],
  friend: ['local-friend', 'friend@gloss.test'],
};
const digest = (code) => createHash('sha256').update(code).digest();
const ticket = (dir, profile) => join(dir, 'login-' + profile + '.json');

export function issueLogin(dir, profile, now = Date.now()) {
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077)
    throw new Error('Use a private Gloss directory.');
  if (!Object.hasOwn(profiles, profile)) throw new Error('Choose primary or friend.');
  const code = profile + '.' + randomBytes(32).toString('base64url');
  const record = { hash: digest(code).toString('hex'), expires: now + 300000 };
  writeFileSync(ticket(dir, profile), JSON.stringify(record), { mode: 0o600 });
  return code;
}

export function consumeLogin(dir, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^(primary|friend)\.[\w-]{43}$/.test(code)) return;
  const profile = code.split('.')[0];
  const path = ticket(dir, profile);
  try {
    const { hash, expires } = JSON.parse(readFileSync(path, 'utf8'));
    if (!(expires > now) || !timingSafeEqual(digest(code), Buffer.from(hash, 'hex'))) return;
    // Claim synchronously before the first database await. Only one request can succeed.
    unlinkSync(path);
    return profiles[profile];
  } catch {
    return;
  }
}

export async function localSession(req, res, store, dir, origin) {
  res.setHeader('Cache-Control', 'no-store');
  if (
    req.method !== 'POST' ||
    req.headers.origin !== origin ||
    req.headers['content-type'] !== 'application/json' ||
    req.headers['sec-fetch-site'] !== 'same-origin' ||
    req.headers.authorization
  )
    return res.writeHead(403).end();
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 256) return res.writeHead(413).end();
  }
  let identity;
  try {
    identity = consumeLogin(dir, JSON.parse(body)?.code);
  } catch {
    return res.writeHead(400).end();
  }
  if (!identity) return res.writeHead(401).end();
  const user = await store.upsertGoogleUser(...identity);
  const token = randomBytes(32).toString('base64url');
  await store.createSession(user.id, digest(token), Date.now() + 86400000);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Set-Cookie':
      'gloss-api-session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400',
  });
  res.end('{"ok":true}');
}

export async function retireSharedSessions(store, dir) {
  const marker = join(dir, 'isolated-sessions-v1');
  try {
    lstatSync(marker);
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const identity of Object.values(profiles)) {
    const user = await store.upsertGoogleUser(...identity);
    await store.account(user.id, (account) => account.revoke({ all: true }));
  }
  writeFileSync(marker, '', { mode: 0o600, flag: 'wx' });
}

if (import.meta.main) {
  if (process.env.NODE_ENV === 'production' || !process.stdout.isTTY)
    throw new Error('Use an interactive development terminal.');
  const dir = join(
    process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'),
    'gloss-studio',
  );
  const profile = process.argv[2] ?? 'primary';
  const code = issueLogin(dir, profile);
  console.log('Private sign-in for ' + profile + '. Open once within five minutes. Do not share.');
  console.log('http://localhost:5173/#local=' + code);
}
