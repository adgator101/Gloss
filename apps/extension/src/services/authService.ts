import { DEFAULT_AUTH_STATE } from '../types/wordType.ts';
import type { AuthResponse, AuthState, AuthUser, ExtensionSettings } from '../types/wordType.ts';

export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.appdata',
] as const;

export const AUTH_STATE_STORAGE_KEY = 'glossAuthState';
export const AUTH_TOKEN_STORAGE_KEY = 'glossAuthToken';
const SETTINGS_STORAGE_KEY = 'settings';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

const DEFAULT_EXPIRES_IN_SECONDS = 3600;
const TOKEN_EXPIRY_SKEW_MS = 60_000;
const NETWORK_TIMEOUT_MS = 10_000;

interface StoredToken {
  accessToken: string;
  expiresAt: number;
  scope: string;
  clientId?: string;
}

export type ParsedOAuthRedirect =
  | { ok: true; accessToken: string; expiresIn: number; scope: string }
  | { ok: false; error: string };

export type ResolvedClientId = {
  clientId: string | null;
  source: 'env' | 'settings' | 'none';
};

function getChrome(): typeof chrome | undefined {
  const g = globalThis as { chrome?: typeof chrome };
  return g.chrome;
}

function canUseStorage(): boolean {
  try {
    const c = getChrome();
    return Boolean(c?.runtime?.id && c.storage?.local && c.storage.session);
  } catch {
    return false;
  }
}

function canUseIdentity(): boolean {
  try {
    const c = getChrome();
    return Boolean(c?.identity && typeof c.identity.launchWebAuthFlow === 'function');
  } catch {
    return false;
  }
}

function readEnvGoogleClientId(): string | null {
  try {
    // Access directly without aliasing or optional chaining so Vite statically inlines the value.
    const raw: unknown = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateStateToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readSettingsClientId(): Promise<string | undefined> {
  if (!canUseStorage()) return undefined;
  try {
    const result = await getChrome()!.storage.local.get(SETTINGS_STORAGE_KEY);
    const settings = result[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
    const raw = settings?.googleClientId;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  } catch {
    return undefined;
  }
}

async function readStoredAuthState(): Promise<AuthState | null> {
  if (!canUseStorage()) return null;
  try {
    const result = await getChrome()!.storage.session.get(AUTH_STATE_STORAGE_KEY);
    const raw = result[AUTH_STATE_STORAGE_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as AuthState;
    if (
      candidate.status !== 'signed_in' &&
      candidate.status !== 'signed_out' &&
      candidate.status !== 'signing_in' &&
      candidate.status !== 'error'
    ) {
      return null;
    }
    return {
      status: candidate.status,
      user: candidate.user ?? null,
      expiresAt: typeof candidate.expiresAt === 'number' ? candidate.expiresAt : undefined,
      configuredClientId:
        typeof candidate.configuredClientId === 'string' ? candidate.configuredClientId : undefined,
      error: typeof candidate.error === 'string' ? candidate.error : undefined,
      lastSignedInAt:
        typeof candidate.lastSignedInAt === 'number' ? candidate.lastSignedInAt : undefined,
    };
  } catch {
    return null;
  }
}

async function readStoredToken(): Promise<StoredToken | null> {
  if (!canUseStorage()) return null;
  try {
    const result = await getChrome()!.storage.session.get(AUTH_TOKEN_STORAGE_KEY);
    const raw = result[AUTH_TOKEN_STORAGE_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Partial<StoredToken>;
    if (
      typeof candidate.accessToken !== 'string' ||
      candidate.accessToken.trim().length === 0 ||
      typeof candidate.expiresAt !== 'number' ||
      !Number.isFinite(candidate.expiresAt)
    ) {
      return null;
    }
    return {
      accessToken: candidate.accessToken,
      expiresAt: candidate.expiresAt,
      scope: typeof candidate.scope === 'string' ? candidate.scope : '',
      clientId: typeof candidate.clientId === 'string' ? candidate.clientId : undefined,
    };
  } catch {
    return null;
  }
}

async function persistAuthState(state: AuthState, token?: StoredToken): Promise<void> {
  if (!canUseStorage()) throw new Error('Extension session storage is unavailable.');
  const cleanState: AuthState = {
    status: state.status,
    user: state.user,
    expiresAt: state.expiresAt,
    configuredClientId: state.configuredClientId,
    error: state.error,
    lastSignedInAt: state.lastSignedInAt,
  };
  const payload: Record<string, unknown> = {
    [AUTH_STATE_STORAGE_KEY]: cleanState,
  };
  if (token) {
    payload[AUTH_TOKEN_STORAGE_KEY] = token;
  }
  await getChrome()!.storage.session.set(payload);
}

async function clearAuthStorage(): Promise<void> {
  if (!canUseStorage()) return;
  await getChrome()!.storage.session.remove([AUTH_STATE_STORAGE_KEY, AUTH_TOKEN_STORAGE_KEY]);
}

export function getRedirectUrl(): string {
  try {
    const url = getChrome()?.identity?.getRedirectURL?.();
    return typeof url === 'string' ? url : '';
  } catch {
    return '';
  }
}

export function resolveGoogleClientId(settingsClientId?: string): ResolvedClientId {
  const fromSettings = typeof settingsClientId === 'string' ? settingsClientId.trim() : '';
  if (fromSettings.length > 0) {
    return { clientId: fromSettings, source: 'settings' };
  }
  const fromEnv = readEnvGoogleClientId();
  if (fromEnv) {
    return { clientId: fromEnv, source: 'env' };
  }
  return { clientId: null, source: 'none' };
}

export function isAuthConfigured(settingsClientId?: string): boolean {
  return resolveGoogleClientId(settingsClientId).clientId !== null;
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  loginHint?: string;
  prompt?: 'none' | 'consent' | 'select_account';
}): string {
  const clientId = params.clientId.trim();
  const redirectUri = params.redirectUri.trim();
  const state = params.state.trim();

  if (!clientId) {
    throw new Error('Missing Google OAuth clientId.');
  }
  if (!redirectUri) {
    throw new Error('Missing OAuth redirectUri.');
  }
  if (!state) {
    throw new Error('Missing OAuth CSRF state.');
  }

  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  url.searchParams.set('state', state);

  if (params.loginHint?.trim()) {
    url.searchParams.set('login_hint', params.loginHint.trim());
  }
  if (params.prompt) {
    url.searchParams.set('prompt', params.prompt);
  }

  return url.toString();
}

/**
 * Parses and strictly validates an OAuth2 implicit-flow redirect URL.
 * If `expires_in` is omitted while `access_token` is present, defaults to 3600 seconds.
 * Any present `expires_in` value must be a finite positive number.
 */
export function parseOAuthRedirectFragment(
  redirectUrl: string,
  expectedState: string,
): ParsedOAuthRedirect {
  if (!redirectUrl || typeof redirectUrl !== 'string') {
    return { ok: false, error: 'Missing OAuth redirect URL.' };
  }
  if (!expectedState || typeof expectedState !== 'string' || expectedState.trim().length === 0) {
    return { ok: false, error: 'Missing expected OAuth state.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(redirectUrl);
  } catch {
    return { ok: false, error: 'Malformed OAuth redirect URL.' };
  }

  const fragmentRaw = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
  const fragmentParams = new URLSearchParams(fragmentRaw);
  const queryParams = parsed.searchParams;

  const oauthError = fragmentParams.get('error') ?? queryParams.get('error');
  if (oauthError) {
    const message =
      oauthError === 'access_denied'
        ? 'Google sign-in was cancelled.'
        : 'Google sign-in failed. Try again.';
    return { ok: false, error: message };
  }

  const returnedState = fragmentParams.get('state') ?? queryParams.get('state');
  if (!returnedState) {
    return { ok: false, error: 'Missing OAuth state parameter.' };
  }
  if (!safeEqual(returnedState, expectedState)) {
    return { ok: false, error: 'OAuth state mismatch (possible CSRF attempt).' };
  }

  const accessToken = fragmentParams.get('access_token')?.trim() ?? '';
  if (!accessToken) {
    return { ok: false, error: 'Missing access_token in OAuth redirect.' };
  }

  const rawExpiresIn = fragmentParams.get('expires_in');
  let expiresIn = DEFAULT_EXPIRES_IN_SECONDS;
  if (rawExpiresIn !== null && rawExpiresIn.trim().length > 0) {
    const trimmed = rawExpiresIn.trim();
    if (!/^\d+(\.\d+)?$/.test(trimmed)) {
      return { ok: false, error: 'Invalid expires_in value in OAuth redirect.' };
    }
    const parsedNum = Number(trimmed);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
      return { ok: false, error: 'Invalid expires_in value in OAuth redirect.' };
    }
    expiresIn = Math.floor(parsedNum) || 1;
  }

  const scope = fragmentParams.get('scope')?.trim() ?? '';
  return { ok: true, accessToken, expiresIn, scope };
}

function launchWebAuthFlow(details: {
  url: string;
  interactive: boolean;
}): Promise<string | undefined> {
  const c = getChrome();
  const identity = c?.identity;
  if (!identity || typeof identity.launchWebAuthFlow !== 'function') {
    return Promise.reject(new Error('Browser identity API is unavailable in this context.'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value?: string, err?: unknown) => {
      if (settled) return;
      settled = true;
      if (err !== undefined) {
        reject(err instanceof Error ? err : new Error(String(err)));
      } else {
        resolve(value);
      }
    };

    try {
      const maybePromise: unknown = identity.launchWebAuthFlow(details, (redirectUrl) => {
        const lastError = c?.runtime?.lastError;
        if (lastError) {
          finish(undefined, new Error(lastError.message || 'OAuth flow failed.'));
          return;
        }
        finish(redirectUrl);
      });

      if (
        maybePromise &&
        typeof maybePromise === 'object' &&
        'then' in maybePromise &&
        typeof (maybePromise as Promise<string | undefined>).then === 'function'
      ) {
        (maybePromise as Promise<string | undefined>).then(
          (url) => finish(url),
          (err) => finish(undefined, err),
        );
      }
    } catch (err) {
      finish(undefined, err);
    }
  });
}

async function fetchGoogleUserInfo(accessToken: string): Promise<AuthUser> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);

  try {
    const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Could not fetch Google profile (${response.status}).`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    const id = typeof data.sub === 'string' ? data.sub.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim() : '';

    if (!id || !email) {
      throw new Error('Google profile response was missing required user information.');
    }

    return {
      id,
      email,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined,
      picture:
        typeof data.picture === 'string' && data.picture.trim() ? data.picture.trim() : undefined,
      provider: 'google',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Timed out while loading Google profile.', { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getAuthState(): Promise<AuthState> {
  const settingsClientId = await readSettingsClientId();
  const resolved = resolveGoogleClientId(settingsClientId);
  const configuredClientId = resolved.clientId ?? undefined;

  if (!canUseStorage()) {
    return {
      ...DEFAULT_AUTH_STATE,
      ...(configuredClientId ? { configuredClientId } : {}),
    };
  }

  const [storedState, storedToken] = await Promise.all([readStoredAuthState(), readStoredToken()]);
  if (!storedState) {
    return {
      ...DEFAULT_AUTH_STATE,
      ...(configuredClientId ? { configuredClientId } : {}),
    };
  }

  const nextState: AuthState = {
    status: storedState.status,
    user: storedState.user,
    expiresAt: storedToken?.expiresAt ?? storedState.expiresAt,
    configuredClientId: configuredClientId ?? storedState.configuredClientId,
    error: storedState.error,
    lastSignedInAt: storedState.lastSignedInAt,
  };

  if (nextState.status === 'signed_in') {
    const expired =
      !storedToken ||
      !Number.isFinite(storedToken.expiresAt) ||
      storedToken.expiresAt <= Date.now();
    if (expired) {
      nextState.status = 'error';
      nextState.error = 'Your Google session expired. Please sign in again.';
    }
  }

  return nextState;
}

export async function signInWithGoogle(options?: {
  clientId?: string;
  interactive?: boolean;
}): Promise<AuthResponse> {
  if (!canUseStorage()) {
    const error = 'This browser needs extension session storage for Google sign-in.';
    return { ok: false, state: { ...DEFAULT_AUTH_STATE, status: 'error', error }, error };
  }
  const interactive = options?.interactive ?? true;
  const settingsClientId = options?.clientId ?? (await readSettingsClientId());
  const resolved = resolveGoogleClientId(settingsClientId);
  const configuredClientId = resolved.clientId ?? undefined;

  if (!resolved.clientId) {
    const error =
      'Google OAuth Client ID is not configured (unconfigured). Add your Client ID in Settings or set VITE_GOOGLE_CLIENT_ID.';
    return {
      ok: false,
      state: {
        ...DEFAULT_AUTH_STATE,
        status: 'error',
        error,
      },
      error,
    };
  }

  if (!canUseIdentity()) {
    const error = 'Browser identity API is unavailable in this environment.';
    return {
      ok: false,
      state: {
        ...DEFAULT_AUTH_STATE,
        status: 'error',
        configuredClientId,
        error,
      },
      error,
    };
  }

  const redirectUri = getRedirectUrl();
  if (!redirectUri) {
    const error = 'Could not determine extension OAuth redirect URL.';
    return {
      ok: false,
      state: {
        ...DEFAULT_AUTH_STATE,
        status: 'error',
        configuredClientId,
        error,
      },
      error,
    };
  }

  const existing = await readStoredAuthState();
  const stateToken = generateStateToken();
  const authUrl = buildGoogleAuthUrl({
    clientId: resolved.clientId,
    redirectUri,
    state: stateToken,
    loginHint: existing?.user?.email,
    prompt: interactive ? 'select_account' : 'none',
  });

  try {
    const redirectResponse = await launchWebAuthFlow({
      url: authUrl,
      interactive,
    });

    if (!redirectResponse) {
      const error = interactive
        ? 'Google sign-in was cancelled.'
        : 'Silent Google sign-in requires user interaction.';
      const state: AuthState = {
        status: existing?.user ? 'error' : 'signed_out',
        user: existing?.user ?? null,
        configuredClientId,
        error,
        lastSignedInAt: existing?.lastSignedInAt,
      };
      return { ok: false, state, error };
    }

    const parsed = parseOAuthRedirectFragment(redirectResponse, stateToken);
    if (!parsed.ok) {
      const state: AuthState = {
        status: 'error',
        user: existing?.user ?? null,
        configuredClientId,
        error:
          parsed.error === 'Google sign-in was cancelled.'
            ? parsed.error
            : 'Google sign-in failed. Try again.',
        lastSignedInAt: existing?.lastSignedInAt,
      };
      return { ok: false, state, error: state.error };
    }

    const user = await fetchGoogleUserInfo(parsed.accessToken);
    const now = Date.now();
    const expiresAt = now + parsed.expiresIn * 1000;

    const nextState: AuthState = {
      status: 'signed_in',
      user,
      expiresAt,
      configuredClientId,
      lastSignedInAt: now,
    };

    const token: StoredToken = {
      accessToken: parsed.accessToken,
      expiresAt,
      scope: parsed.scope,
      clientId: resolved.clientId,
    };

    await persistAuthState(nextState, token);
    return { ok: true, state: nextState };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Google sign-in failed.';
    const lowered = rawMsg.toLowerCase();
    const error =
      lowered.includes('cancel') ||
      lowered.includes('did not approve') ||
      lowered.includes('closed')
        ? 'Google sign-in was cancelled.'
        : 'Google sign-in failed. Try again.';

    const state: AuthState = {
      status: 'error',
      user: existing?.user ?? null,
      configuredClientId,
      error,
      lastSignedInAt: existing?.lastSignedInAt,
    };
    return { ok: false, state, error };
  }
}

export async function getValidAccessToken(options?: {
  interactive?: boolean;
  clientId?: string;
}): Promise<string | null> {
  if (!canUseStorage()) return null;

  const token = await readStoredToken();
  if (token && token.expiresAt > Date.now() + TOKEN_EXPIRY_SKEW_MS) {
    return token.accessToken;
  }

  const storedState = await readStoredAuthState();
  const hadUser = Boolean(storedState?.user);

  if (canUseIdentity() && (hadUser || options?.interactive === true)) {
    const silent = await signInWithGoogle({
      clientId: options?.clientId,
      interactive: false,
    });
    if (silent.ok) {
      const refreshed = await readStoredToken();
      if (refreshed && refreshed.expiresAt > Date.now() + TOKEN_EXPIRY_SKEW_MS) {
        return refreshed.accessToken;
      }
    }

    if (options?.interactive === true) {
      const interactiveRes = await signInWithGoogle({
        clientId: options?.clientId,
        interactive: true,
      });
      if (interactiveRes.ok) {
        const refreshed = await readStoredToken();
        if (refreshed && refreshed.expiresAt > Date.now() + TOKEN_EXPIRY_SKEW_MS) {
          return refreshed.accessToken;
        }
      }
    }
  }

  return null;
}

export async function signOutGoogle(): Promise<AuthResponse> {
  const token = await readStoredToken();
  const settingsClientId = await readSettingsClientId();
  const resolved = resolveGoogleClientId(settingsClientId);
  const configuredClientId = resolved.clientId ?? undefined;

  if (token?.accessToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
    try {
      await fetch(GOOGLE_REVOKE_ENDPOINT, {
        method: 'POST',
        body: new URLSearchParams({ token: token.accessToken }),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        signal: controller.signal,
      });
    } catch {
      // Best-effort revocation; always complete local sign-out.
    } finally {
      clearTimeout(timer);
    }
  }

  await clearAuthStorage();

  const nextState: AuthState = {
    ...DEFAULT_AUTH_STATE,
    ...(configuredClientId ? { configuredClientId } : {}),
  };
  return { ok: true, state: nextState };
}
