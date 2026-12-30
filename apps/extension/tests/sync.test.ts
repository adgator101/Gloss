import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGoogleAuthUrl,
  GOOGLE_SCOPES,
  isAuthConfigured,
  parseOAuthRedirectFragment,
  resolveGoogleClientId,
} from '../src/services/authService.ts';
import {
  mergeHistory,
  mergeSavedWords,
  mergeSettings,
  mergeStats,
  mergeSyncPayloads,
} from '../src/services/syncService.ts';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS } from '../src/types/wordType.ts';
import type {
  ExtensionSettings,
  HistoryEntry,
  LearningStats,
  SavedWord,
  SyncPayload,
} from '../src/types/wordType.ts';

function makeWord(overrides: Partial<SavedWord> & { word: string }): SavedWord {
  return {
    phonetic: null,
    partOfSpeech: 'noun',
    definition: `definition of ${overrides.word}`,
    savedAt: 1000,
    ...overrides,
  };
}

describe('authService helpers', () => {
  it('resolves Google Client ID from settings over env/none', () => {
    const empty = resolveGoogleClientId(undefined);
    assert.equal(empty.clientId, null);
    assert.equal(empty.source, 'none');
    assert.equal(isAuthConfigured(undefined), false);

    const whitespace = resolveGoogleClientId('   ');
    assert.equal(whitespace.clientId, null);
    assert.equal(whitespace.source, 'none');

    const fromSettings = resolveGoogleClientId('  12345.apps.googleusercontent.com  ');
    assert.equal(fromSettings.clientId, '12345.apps.googleusercontent.com');
    assert.equal(fromSettings.source, 'settings');
    assert.equal(isAuthConfigured('12345.apps.googleusercontent.com'), true);
  });

  it('builds valid implicit-flow OAuth2 URL with scopes and optional hints', () => {
    const urlStr = buildGoogleAuthUrl({
      clientId: 'my-client-id.apps.googleusercontent.com',
      redirectUri: 'https://abcdef.chromiumapp.org/',
      state: 'csrf-state-123',
      loginHint: 'user@example.com',
      prompt: 'select_account',
    });

    const url = new URL(urlStr);
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.pathname, '/o/oauth2/v2/auth');
    assert.equal(url.searchParams.get('client_id'), 'my-client-id.apps.googleusercontent.com');
    assert.equal(url.searchParams.get('redirect_uri'), 'https://abcdef.chromiumapp.org/');
    assert.equal(url.searchParams.get('response_type'), 'token');
    assert.equal(url.searchParams.get('include_granted_scopes'), 'true');
    assert.equal(url.searchParams.get('state'), 'csrf-state-123');
    assert.equal(url.searchParams.get('login_hint'), 'user@example.com');
    assert.equal(url.searchParams.get('prompt'), 'select_account');
    assert.equal(url.searchParams.get('scope'), GOOGLE_SCOPES.join(' '));
  });

  it('rejects missing required fields in buildGoogleAuthUrl', () => {
    assert.throws(() =>
      buildGoogleAuthUrl({ clientId: '', redirectUri: 'https://x/', state: 's' }),
    );
    assert.throws(() => buildGoogleAuthUrl({ clientId: 'c', redirectUri: '  ', state: 's' }));
    assert.throws(() =>
      buildGoogleAuthUrl({ clientId: 'c', redirectUri: 'https://x/', state: '' }),
    );
  });

  it('parses a valid OAuth redirect fragment', () => {
    const redirect =
      'https://abcdef.chromiumapp.org/#access_token=ya29.token&expires_in=3599&scope=openid%20email&state=expected-state';
    const result = parseOAuthRedirectFragment(redirect, 'expected-state');
    assert.deepEqual(result, {
      ok: true,
      accessToken: 'ya29.token',
      expiresIn: 3599,
      scope: 'openid email',
    });
  });

  it('defaults expires_in to 3600 when omitted with valid token', () => {
    const redirect = 'https://abcdef.chromiumapp.org/#access_token=ya29.token&state=s1';
    const result = parseOAuthRedirectFragment(redirect, 's1');
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.expiresIn, 3600);
      assert.equal(result.scope, '');
    }
  });

  it('rejects invalid expires_in values', () => {
    for (const bad of ['0', '-10', 'abc', 'Infinity']) {
      const redirect = `https://abcdef.chromiumapp.org/#access_token=tok&expires_in=${bad}&state=s1`;
      const result = parseOAuthRedirectFragment(redirect, 's1');
      assert.equal(result.ok, false, `expected failure for expires_in=${bad}`);
    }
  });

  it('rejects CSRF state mismatch and missing state', () => {
    const mismatch = 'https://abcdef.chromiumapp.org/#access_token=tok&state=wrong-state';
    const res1 = parseOAuthRedirectFragment(mismatch, 'right-state');
    assert.equal(res1.ok, false);
    if (!res1.ok) assert.match(res1.error, /mismatch/i);

    const missing = 'https://abcdef.chromiumapp.org/#access_token=tok';
    const res2 = parseOAuthRedirectFragment(missing, 'right-state');
    assert.equal(res2.ok, false);
    if (!res2.ok) assert.match(res2.error, /missing.*state/i);
  });

  it('keeps OAuth details from fragments and query strings out of sign-in messages', () => {
    const fragErr =
      'https://abcdef.chromiumapp.org/#error=access_denied&error_description=User%20denied%20access';
    const res1 = parseOAuthRedirectFragment(fragErr, 's1');
    assert.equal(res1.ok, false);
    if (!res1.ok) assert.equal(res1.error, 'Google sign-in was cancelled.');

    const queryErr = 'https://abcdef.chromiumapp.org/?error=invalid_request';
    const res2 = parseOAuthRedirectFragment(queryErr, 's1');
    assert.equal(res2.ok, false);
    if (!res2.ok) assert.equal(res2.error, 'Google sign-in failed. Try again.');
  });

  it('rejects malformed redirect URLs and missing access_token', () => {
    assert.equal(parseOAuthRedirectFragment('not a url', 's1').ok, false);
    assert.equal(
      parseOAuthRedirectFragment('https://abcdef.chromiumapp.org/#state=s1', 's1').ok,
      false,
    );
  });
});

describe('mergeSavedWords', () => {
  it('keeps local-only words and adds remote-only words case-insensitively', () => {
    const local = [makeWord({ word: 'Alpha', savedAt: 1000 })];
    const remote = [makeWord({ word: 'Beta', savedAt: 2000 })];
    const { merged, added, updated, deleted } = mergeSavedWords(local, remote);

    assert.equal(merged.length, 2);
    assert.equal(added, 1);
    assert.equal(updated, 0);
    assert.equal(deleted, 0);
    assert.deepEqual(
      merged.map((w) => w.word),
      ['Beta', 'Alpha'],
    );
  });

  it('applies Last-Write-Wins on updates using updatedAt/savedAt', () => {
    const local = [
      makeWord({ word: 'Lexicon', definition: 'old def', savedAt: 1000, updatedAt: 1500 }),
    ];
    const remote = [
      makeWord({ word: 'lexicon', definition: 'new def', savedAt: 1000, updatedAt: 2500 }),
    ];
    const { merged, added, updated, deleted } = mergeSavedWords(local, remote);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].definition, 'new def');
    assert.equal(added, 0);
    assert.equal(updated, 1);
    assert.equal(deleted, 0);
  });

  it('lets a newer tombstone delete an older save without resurrecting it', () => {
    const local = [makeWord({ word: 'Ephemeral', savedAt: 1000, updatedAt: 1500 })];
    const remote = [
      makeWord({ word: 'ephemeral', savedAt: 1000, updatedAt: 1200, deletedAt: 3000 }),
    ];
    const { merged, deleted } = mergeSavedWords(local, remote);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].deletedAt, 3000);
    assert.equal(deleted, 1);
  });

  it('lets a newer re-save beat an older tombstone and strips stale deletedAt', () => {
    const local = [makeWord({ word: 'Phoenix', savedAt: 1000, deletedAt: 2000 })];
    const remote = [
      makeWord({
        word: 'phoenix',
        definition: 'reborn',
        savedAt: 3000,
        updatedAt: 3000,
        deletedAt: 2000,
      }),
    ];
    const { merged, updated, deleted } = mergeSavedWords(local, remote);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].definition, 'reborn');
    assert.equal(merged[0].deletedAt, undefined);
    assert.equal(updated, 1);
    assert.equal(deleted, 0);
  });

  it('prefers tombstone when timestamps tie exactly', () => {
    const local = [makeWord({ word: 'TieWord', savedAt: 2000, updatedAt: 2000 })];
    const remote = [makeWord({ word: 'tieword', savedAt: 1000, deletedAt: 2000 })];
    const { merged, deleted } = mergeSavedWords(local, remote);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].deletedAt, 2000);
    assert.equal(deleted, 1);
  });

  it('merges tags and breaks SRS ties by lastReviewedAt/repetitions on equal timestamps', () => {
    const local = [
      makeWord({
        word: 'SrsWord',
        savedAt: 2000,
        updatedAt: 2000,
        tags: ['Reading', 'SciFi'],
        srs: {
          ease: 2.5,
          interval: 1,
          repetitions: 1,
          dueAt: 5000,
          lastReviewedAt: 2000,
          lapses: 0,
          status: 'review',
        },
      }),
    ];
    const remote = [
      makeWord({
        word: 'srsword',
        savedAt: 2000,
        updatedAt: 2000,
        tags: ['scifi', 'Favorites'],
        srs: {
          ease: 2.6,
          interval: 6,
          repetitions: 2,
          dueAt: 9000,
          lastReviewedAt: 2500,
          lapses: 0,
          status: 'review',
        },
      }),
    ];

    const { merged, updated } = mergeSavedWords(local, remote);
    assert.equal(updated, 1);
    assert.deepEqual(merged[0].tags, ['Reading', 'SciFi', 'Favorites']);
    assert.equal(merged[0].srs?.repetitions, 2);
    assert.equal(merged[0].srs?.interval, 6);
  });
});

describe('mergeSettings, mergeHistory, mergeStats, mergeSyncPayloads', () => {
  it('merges settings by updatedAt while preserving local googleClientId and defaults', () => {
    const local: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      theme: 'light',
      googleClientId: 'local-client.apps.googleusercontent.com',
      updatedAt: 1000,
    };
    const remote: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      theme: 'dark',
      fontSize: 'lg',
      googleClientId: undefined,
      updatedAt: 2000,
    };

    const merged = mergeSettings(local, remote);
    assert.equal(merged.theme, 'dark');
    assert.equal(merged.fontSize, 'lg');
    assert.equal(merged.googleClientId, 'local-client.apps.googleusercontent.com');
    assert.equal(merged.showSelectionButton, DEFAULT_SETTINGS.showSelectionButton);
    assert.equal(merged.updatedAt, 2000);
  });

  it('merges history case-insensitively keeping newest lookedUpAt and capping maxItems', () => {
    const local: HistoryEntry[] = [
      'hello',
      { word: 'London', lookedUpAt: 3000, partOfSpeech: 'noun' },
      { word: 'alpha', lookedUpAt: 1000 },
    ];
    const remote: HistoryEntry[] = [
      { word: 'Hello', lookedUpAt: 4000, sourceUrl: 'https://example.com' },
      { word: 'london', lookedUpAt: 2000 },
      { word: 'beta', lookedUpAt: 5000 },
    ];

    const merged = mergeHistory(local, remote, 3);
    assert.equal(merged.length, 3);
    assert.deepEqual(
      merged.map((h) => h.word),
      ['beta', 'Hello', 'London'],
    );
    assert.equal(merged[1].sourceUrl, 'https://example.com');
  });

  it('merges learning stats monotonically with latest-date streak & same-day max', () => {
    const local: LearningStats = {
      ...DEFAULT_LEARNING_STATS,
      totalLookups: 40,
      totalReviews: 20,
      correctReviews: 15,
      streakDays: 3,
      longestStreakDays: 7,
      lastStudyDate: '2026-12-24',
      todayReviews: 4,
      lastLookupDate: '2026-12-25',
      todayLookups: 6,
      dailyGoal: 10,
      updatedAt: 1000,
    };
    const remote: LearningStats = {
      ...DEFAULT_LEARNING_STATS,
      totalLookups: 35,
      totalReviews: 25,
      correctReviews: 21,
      streakDays: 5,
      longestStreakDays: 6,
      lastStudyDate: '2026-12-25',
      todayReviews: 8,
      lastLookupDate: '2026-12-25',
      todayLookups: 9,
      dailyGoal: 15,
      updatedAt: 2000,
    };

    const merged = mergeStats(local, remote);
    assert.equal(merged.totalLookups, 40);
    assert.equal(merged.totalReviews, 25);
    assert.equal(merged.correctReviews, 21);
    assert.equal(merged.streakDays, 5);
    assert.equal(merged.longestStreakDays, 7);
    assert.equal(merged.todayReviews, 8);
    assert.equal(merged.todayLookups, 9);
    assert.equal(merged.dailyGoal, 15);
    assert.equal(merged.updatedAt, 2000);
  });

  it('merges full SyncPayloads and increments revision', () => {
    const local: SyncPayload = {
      meta: {
        schemaVersion: 1,
        deviceId: 'device-local',
        lastModifiedAt: 1000,
        revision: 2,
        strategy: 'lww',
      },
      savedWords: [makeWord({ word: 'Local', savedAt: 1000 })],
      history: [{ word: 'local', lookedUpAt: 1000 }],
      settings: { ...DEFAULT_SETTINGS, theme: 'light', updatedAt: 1000 },
      stats: { ...DEFAULT_LEARNING_STATS, totalLookups: 10, updatedAt: 1000 },
    };
    const remote: SyncPayload = {
      meta: {
        schemaVersion: 1,
        deviceId: 'device-remote',
        lastModifiedAt: 2500,
        driveFileId: 'drive-123',
        revision: 4,
        strategy: 'lww',
      },
      savedWords: [makeWord({ word: 'Remote', savedAt: 2500 })],
      history: [{ word: 'remote', lookedUpAt: 2500 }],
      settings: { ...DEFAULT_SETTINGS, theme: 'dark', updatedAt: 2500 },
      stats: { ...DEFAULT_LEARNING_STATS, totalLookups: 14, updatedAt: 2500 },
    };

    const { payload, added, updated, deleted } = mergeSyncPayloads(local, remote);
    assert.equal(added, 1);
    assert.equal(updated, 0);
    assert.equal(deleted, 0);
    assert.equal(payload.meta.deviceId, 'device-local');
    assert.equal(payload.meta.driveFileId, 'drive-123');
    assert.equal(payload.meta.revision, 5);
    assert.equal(payload.meta.lastModifiedAt, 2500);
    assert.equal(payload.savedWords.length, 2);
    assert.equal(payload.settings?.theme, 'dark');
    assert.equal(payload.stats?.totalLookups, 14);
    assert.equal(payload.history?.length, 2);
  });
});

it('declines sign-in before opening Google if session storage is unavailable', async (t) => {
  const { signInWithGoogle, getValidAccessToken } = await import('../src/services/authService.ts');
  const launchWebAuthFlow = t.mock.fn();
  Object.assign(globalThis, {
    chrome: {
      runtime: { id: 'test' },
      identity: { launchWebAuthFlow },
      storage: { local: { get: async () => ({}) } },
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'));
  const result = await signInWithGoogle({ clientId: 'test.apps.googleusercontent.com' });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /session storage/);
  assert.equal(await getValidAccessToken({ interactive: true }), null);
  assert.equal(launchWebAuthFlow.mock.callCount(), 0);
});

it('keeps Google credentials in extension session storage and clears them on logout', async (t) => {
  const { signInWithGoogle, signOutGoogle, getValidAccessToken, getAuthState } =
    await import('../src/services/authService.ts');
  const session: Record<string, unknown> = {};
  const redirect = 'https://test.chromiumapp.org/';
  Object.assign(globalThis, {
    chrome: {
      runtime: { id: 'test' },
      identity: {
        getRedirectURL: () => redirect,
        launchWebAuthFlow: async ({ url }: { url: string }) =>
          redirect +
          '#access_token=test-session&expires_in=3600&state=' +
          new URL(url).searchParams.get('state'),
      },
      storage: {
        local: {
          async get() {
            return {};
          },
        },
        session: {
          async get() {
            return session;
          },
          async set(values: typeof session) {
            Object.assign(session, values);
          },
          async remove(keys: string[]) {
            for (const key of keys) delete session[key];
          },
        },
      },
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'));
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ sub: 'test-sub', email: 'test@example.com' }),
  );
  const result = await signInWithGoogle({ clientId: 'test.apps.googleusercontent.com' });
  assert.equal(result.ok, true, result.error);
  assert.ok(!JSON.stringify(await getAuthState()).includes('test-session'));
  assert.equal(await getValidAccessToken(), 'test-session');
  await signOutGoogle();
  assert.deepEqual(session, {});
});
