export interface ApiConfig {
  port: number;
  apiOrigin: string;
  webOrigin: string;
  allowedOrigins: Set<string>;
  firefoxApproval: boolean;
  sessionKey: Uint8Array | null;
  libraryKey: Uint8Array | null;
  google: {
    clientId: string;
    clientSecret: string;
  } | null;
  wiktionaryUserAgent: string;
  datamuseApiKey?: string;
  ai: {
    apiKey: string;
    baseUrl: string;
    model: string;
    dailyQuota: number;
  } | null;
  speech: {
    key: string;
    region: string;
    dailySecondsQuota: number;
  } | null;
  sessionTtlSeconds: number;
  allowInsecureLocalCookies: boolean;
}

function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (
      !url.hostname ||
      url.hostname.includes('*') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname && url.pathname !== '/')
    )
      return null;
    if (url.protocol === 'https:') return url.origin;
    if (
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
    ) {
      return url.origin;
    }
    if (!url.port && (url.protocol === 'chrome-extension:' || url.protocol === 'moz-extension:')) {
      return `${url.protocol}//${url.host}`;
    }
    return null;
  } catch {
    return null;
  }
}

function parsePositiveInt(raw: string | undefined, fallback: number, max = 100_000): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return fallback;
  return Math.min(num, max);
}

export function loadConfig(env: Record<string, string | undefined>): ApiConfig {
  const production = env.NODE_ENV === 'production';
  function serviceOrigin(key: string, fallback: string) {
    if (!production && !env[key]?.trim()) return fallback;
    const origin = normalizeOrigin(env[key]);
    if (origin?.startsWith('https://') || (!production && origin?.startsWith('http://'))) {
      return origin;
    }
    throw new Error(`Set ${key} to an exact HTTPS origin. HTTP is limited to local development.`);
  }
  const apiOrigin = serviceOrigin('GLOSS_API_ORIGIN', 'http://localhost:8787');
  const webOrigin = serviceOrigin('GLOSS_WEB_ORIGIN', 'http://localhost:5173');
  const allowedOrigins = new Set<string>([webOrigin]);
  for (const part of (env.GLOSS_EXTENSION_ORIGINS ?? '').split(',')) {
    if (!part.trim()) continue;
    const normalized = normalizeOrigin(part);
    if (!normalized || !/^(chrome|moz)-extension:\/\//.test(normalized)) {
      throw new Error(
        'GLOSS_EXTENSION_ORIGINS accepts exact Chrome and Firefox extension origins only.',
      );
    }
    allowedOrigins.add(normalized);
  }

  let sessionKey: Uint8Array | null = null;
  if (env.GLOSS_SESSION_KEY) {
    const buf = Buffer.from(env.GLOSS_SESSION_KEY, 'base64url');
    if (buf.length === 32) sessionKey = new Uint8Array(buf);
  }

  const libraryKey = env.GLOSS_LIBRARY_KEY ? Buffer.from(env.GLOSS_LIBRARY_KEY, 'base64url') : null;
  if (
    libraryKey &&
    (libraryKey.length !== 32 ||
      libraryKey.toString('base64url') !== env.GLOSS_LIBRARY_KEY ||
      (sessionKey && libraryKey.equals(sessionKey)))
  )
    throw new Error('Use a separate 32-byte base64url GLOSS_LIBRARY_KEY.');

  const google =
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim() && sessionKey
      ? {
          clientId: env.GOOGLE_CLIENT_ID.trim(),
          clientSecret: env.GOOGLE_CLIENT_SECRET.trim(),
        }
      : null;

  const aiBase = env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1';
  const ai =
    env.OPENAI_API_KEY?.trim() && aiBase.startsWith('https://')
      ? {
          apiKey: env.OPENAI_API_KEY.trim(),
          baseUrl: aiBase.replace(/\/+$/, ''),
          model: env.OPENAI_MODEL?.trim() || 'gpt-4.1-mini',
          dailyQuota: parsePositiveInt(env.AI_DAILY_QUOTA, 40, 1000),
        }
      : null;

  const region = env.AZURE_SPEECH_REGION?.trim() ?? '';
  const speech =
    env.AZURE_SPEECH_KEY?.trim() && /^[a-z0-9-]{3,32}$/i.test(region)
      ? {
          key: env.AZURE_SPEECH_KEY.trim(),
          region: region.toLowerCase(),
          dailySecondsQuota: parsePositiveInt(env.SPEECH_DAILY_SECONDS_QUOTA, 300, 7200),
        }
      : null;

  const apiUrl = new URL(apiOrigin);
  return {
    port: parsePositiveInt(env.PORT, 8787, 65535),
    apiOrigin,
    webOrigin,
    allowedOrigins,
    firefoxApproval: env.GLOSS_FIREFOX_APPROVAL === '1',
    sessionKey,
    libraryKey,
    google,
    wiktionaryUserAgent:
      env.WIKTIONARY_USER_AGENT?.trim() || 'GlossAPI/0.1 (+https://github.com/adgator101/Gloss)',
    datamuseApiKey: env.DATAMUSE_API_KEY?.trim() || undefined,
    ai,
    speech,
    sessionTtlSeconds: 7 * 24 * 60 * 60,
    allowInsecureLocalCookies:
      apiUrl.protocol === 'http:' &&
      (apiUrl.hostname === 'localhost' || apiUrl.hostname === '127.0.0.1'),
  };
}
