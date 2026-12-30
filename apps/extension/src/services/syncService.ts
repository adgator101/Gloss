import { UserError } from '@gloss/core/errors';
import { withLegacyGoal } from '@gloss/core';
import {
  decryptPractice,
  encryptPractice,
  withLibraryLock,
  DriveError,
  getVaultBinding,
  readDrive,
  writeDrive,
  prepareSync,
  rememberSyncKey,
  withVaultLock,
  lockSyncKey,
} from '@gloss/core';
export { SYNC_FILE_NAME } from '@gloss/core';
import {
  getWordMaxTimestamp,
  mergeHistory,
  mergeSyncPayloads,
  MAX_SYNC_HISTORY_ITEMS,
  SYNC_SCHEMA_VERSION,
} from '@gloss/core/syncMerge';
export * from '@gloss/core/syncMerge';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS, DEFAULT_SYNC_STATE } from '../types/wordType.ts';
import type {
  ExtensionSettings,
  LearningStats,
  LookupHistoryEntry,
  SavedWord,
  SyncErrorCode,
  SyncPayload,
  SyncResponse,
  SyncResult,
  SyncState,
} from '../types/wordType.ts';
import { getAuthState, getValidAccessToken } from './authService.ts';

const STORAGE_KEYS = {
  savedWords: 'savedWords',
  historyEntries: 'glossHistoryEntries',
  searchHistory: 'searchHistory',
  settings: 'settings',
  learningStats: 'glossLearningStats',
  syncState: 'glossSyncState',
  deviceId: 'glossDeviceId',
} as const;

function getChrome(): typeof chrome | undefined {
  const g = globalThis as { chrome?: typeof chrome };
  return g.chrome;
}

function canUseStorage(): boolean {
  try {
    const c = getChrome();
    return Boolean(c?.runtime?.id && c.storage?.local);
  } catch {
    return false;
  }
}

function isOnline(): boolean {
  try {
    const nav = globalThis.navigator;
    if (nav && typeof nav.onLine === 'boolean') {
      return nav.onLine;
    }
    return true;
  } catch {
    return true;
  }
}

async function readSyncState(): Promise<SyncState> {
  if (!canUseStorage()) return { ...DEFAULT_SYNC_STATE };
  try {
    const result = await getChrome()!.storage.local.get(STORAGE_KEYS.syncState);
    const raw = result[STORAGE_KEYS.syncState];
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SYNC_STATE };
    const candidate = raw as Partial<SyncState>;
    return {
      status:
        candidate.status === 'idle' ||
        candidate.status === 'syncing' ||
        candidate.status === 'synced' ||
        candidate.status === 'offline' ||
        candidate.status === 'conflict' ||
        candidate.status === 'error'
          ? candidate.status
          : 'idle',
      lastSyncedAt: typeof candidate.lastSyncedAt === 'number' ? candidate.lastSyncedAt : undefined,
      lastError: typeof candidate.lastError === 'string' ? candidate.lastError : undefined,
      errorCode: candidate.errorCode,
      driveFileId: typeof candidate.driveFileId === 'string' ? candidate.driveFileId : undefined,
      pendingChanges: typeof candidate.pendingChanges === 'number' ? candidate.pendingChanges : 0,
      deviceId: typeof candidate.deviceId === 'string' ? candidate.deviceId : undefined,
    };
  } catch {
    return { ...DEFAULT_SYNC_STATE };
  }
}

async function saveSyncState(state: SyncState): Promise<void> {
  if (!canUseStorage()) return;
  try {
    await getChrome()!.storage.local.set({ [STORAGE_KEYS.syncState]: state });
  } catch {
    // Ignore storage write errors in degraded environments.
  }
}

async function getOrCreateDeviceId(): Promise<string> {
  if (!canUseStorage()) return 'local-device';
  const storage = getChrome()!.storage.local;
  const result = await storage.get(STORAGE_KEYS.deviceId);
  const existing = result[STORAGE_KEYS.deviceId];
  if (typeof existing === 'string' && existing.trim().length > 0) {
    return existing;
  }
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  const deviceId = `gloss-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  await storage.set({ [STORAGE_KEYS.deviceId]: deviceId });
  return deviceId;
}

async function readLocalSyncPayload(
  deviceId: string,
  driveFileId?: string,
  encrypted = false,
): Promise<SyncPayload> {
  const storage = getChrome()!.storage.local;
  const data = await storage.get([
    STORAGE_KEYS.savedWords,
    STORAGE_KEYS.historyEntries,
    'glossHistoryClearedAt',
    STORAGE_KEYS.searchHistory,
    STORAGE_KEYS.settings,
    STORAGE_KEYS.learningStats,
    ...(encrypted ? ['glossPracticeVault'] : []),
  ]);

  const savedWords = data[STORAGE_KEYS.savedWords] ?? [];
  if (!Array.isArray(savedWords))
    throw new DriveError('Could not read the local wordbook. No changes made.');

  const richHistory = Array.isArray(data[STORAGE_KEYS.historyEntries])
    ? (data[STORAGE_KEYS.historyEntries] as LookupHistoryEntry[])
    : [];
  const legacyHistory = Array.isArray(data[STORAGE_KEYS.searchHistory])
    ? (data[STORAGE_KEYS.searchHistory] as string[])
    : [];
  const history = mergeHistory(richHistory, legacyHistory, MAX_SYNC_HISTORY_ITEMS);

  const settings: ExtensionSettings = {
    ...DEFAULT_SETTINGS,
    ...((data[STORAGE_KEYS.settings] as Partial<ExtensionSettings> | undefined) ?? {}),
  };

  const stats: LearningStats = withLegacyGoal(
    {
      ...DEFAULT_LEARNING_STATS,
      ...((data[STORAGE_KEYS.learningStats] as Partial<LearningStats> | undefined) ?? {}),
    },
    settings.dailyReviewGoal,
  );

  const maxWordTs = savedWords.reduce((max, w) => Math.max(max, getWordMaxTimestamp(w)), 0);
  const lastModifiedAt = Math.max(
    maxWordTs,
    settings.updatedAt ?? 0,
    stats.updatedAt ?? 0,
    history[0]?.lookedUpAt ?? 0,
  );

  return {
    meta: {
      schemaVersion: SYNC_SCHEMA_VERSION,
      ...(typeof data.glossHistoryClearedAt === 'number'
        ? { historyClearedAt: data.glossHistoryClearedAt }
        : {}),
      deviceId,
      lastModifiedAt,
      ...(driveFileId ? { driveFileId } : {}),
      strategy: 'lww',
    },
    ...(encrypted && data.glossPracticeVault
      ? { practice: await decryptPractice(data.glossPracticeVault as string) }
      : {}),
    savedWords: savedWords as SavedWord[],
    history,
    settings,
    stats,
  };
}

async function writeLocalSyncPayload(payload: SyncPayload, previous: SyncPayload): Promise<void> {
  const storage = getChrome()!.storage.local;
  const historyEntries = payload.history ?? [];
  const searchHistory = historyEntries.map((entry) => entry.word).slice(0, MAX_SYNC_HISTORY_ITEMS);

  await storage.set({
    ...(payload.practice && JSON.stringify(previous.practice) !== JSON.stringify(payload.practice)
      ? { glossPracticeVault: await encryptPractice(payload.practice) }
      : {}),
    [STORAGE_KEYS.savedWords]: payload.savedWords,
    [STORAGE_KEYS.historyEntries]: historyEntries,
    glossHistoryClearedAt: payload.meta.historyClearedAt ?? 0,
    [STORAGE_KEYS.searchHistory]: searchHistory,
    [STORAGE_KEYS.settings]: payload.settings ?? DEFAULT_SETTINGS,
    [STORAGE_KEYS.learningStats]: payload.stats ?? DEFAULT_LEARNING_STATS,
  });
}

export async function inspectDrive() {
  const token = await getValidAccessToken();
  const { user } = await getAuthState();
  if (!token || !user) throw new UserError('Sign in with Google first.');
  return { ownerId: user.id, snapshot: await readDrive(token, user.id) };
}

export async function lockExtensionSync() {
  await lockSyncKey();
  await saveSyncState({ ...DEFAULT_SYNC_STATE });
}

export async function getSyncState(): Promise<SyncState> {
  return readSyncState();
}

async function performSync(options?: {
  interactive?: boolean;
  direction?: 'both' | 'push' | 'pull';
}): Promise<SyncResponse> {
  const direction = options?.direction ?? 'both';
  const previousState = await readSyncState();

  if (!canUseStorage()) {
    const error = 'Extension storage is unavailable.';
    const state: SyncState = {
      ...previousState,
      status: 'error',
      lastError: error,
      errorCode: 'unknown',
    };
    return { ok: false, state, error };
  }

  if (!isOnline()) {
    const error = 'You appear to be offline. Changes will sync when back online.';
    const state: SyncState = {
      ...previousState,
      status: 'offline',
      lastError: error,
      errorCode: 'network',
    };
    await saveSyncState(state);
    return {
      ok: false,
      state,
      result: { ok: false, status: 'offline', error, errorCode: 'network' },
      error,
    };
  }

  const accessToken = await getValidAccessToken({ interactive: options?.interactive });
  if (!accessToken) {
    const error = 'Please sign in with Google to sync your wordbook.';
    const state: SyncState = {
      ...previousState,
      status: 'error',
      lastError: error,
      errorCode: 'unauthenticated',
    };
    await saveSyncState(state);
    return {
      ok: false,
      state,
      result: { ok: false, status: 'error', error, errorCode: 'unauthenticated' },
      error,
    };
  }

  const deviceId = previousState.deviceId ?? (await getOrCreateDeviceId());
  await saveSyncState({
    ...previousState,
    status: 'syncing',
    deviceId,
    lastError: undefined,
    errorCode: undefined,
  });

  try {
    const ownerId = (await getAuthState()).user?.id;
    if (!ownerId) throw new DriveError('Sign in with Google first.', 'unauthenticated');
    const binding = await getVaultBinding();
    if (!binding?.key || binding.ownerId !== ownerId)
      throw new DriveError('Unlock encrypted sync in Gloss.', 'locked');
    const remote = await readDrive(accessToken, ownerId, true);
    let finalFileId = remote.version.split(':')[0];
    if (remote.format === 'new') finalFileId = '';
    const local = await readLocalSyncPayload(deviceId, finalFileId || undefined, !!binding?.key);
    const prepared = await prepareSync(local, remote, ownerId, binding, direction);
    const { payload, added, updated, deleted, downloaded } = prepared;
    const syncedAt = payload.meta.lastSyncedAt!;
    let uploaded = 0;
    if (prepared.content) {
      const file = await writeDrive(
        accessToken,
        ownerId,
        remote.version,
        prepared.content,
        prepared.mode,
      );
      finalFileId = file.id;
      uploaded = payload.savedWords.length;
    }
    if (binding?.key && binding.setupVersion && (prepared.content || remote.format === 'encrypted'))
      await rememberSyncKey(binding.key);
    // Captures, edits and reviews can happen while Drive is responding.
    if ((direction !== 'push' || prepared.mode === 'migrate') && remote.format !== 'new') {
      await withLibraryLock(async () => {
        const latest = await readLocalSyncPayload(deviceId, finalFileId, !!binding?.key);
        const combined = mergeSyncPayloads(latest, payload).payload;
        // Never enable uploads on a device because of another device's preference.
        if (combined.settings) {
          combined.settings.autoSync = latest.settings?.autoSync ?? false;
          combined.settings.saveContextSentence = latest.settings?.saveContextSentence ?? false;
          combined.settings.googleClientId = latest.settings?.googleClientId;
        }
        await writeLocalSyncPayload(combined, latest);
      });
    }

    const nextState: SyncState = {
      status: 'synced',
      lastSyncedAt: syncedAt,
      driveFileId: finalFileId,
      pendingChanges: 0,
      deviceId,
    };
    await saveSyncState(nextState);

    const result: SyncResult = {
      ok: true,
      status: 'synced',
      uploaded,
      downloaded,
      merged: added + updated,
      deleted,
      conflictsResolved: updated,
      syncedAt,
    };

    return { ok: true, state: nextState, result };
  } catch (err) {
    let errorCode: SyncErrorCode = 'unknown';
    let status: SyncState['status'] = 'error';
    let error = 'Cloud sync failed.';

    if (err instanceof DriveError) {
      if (err.code === 'invalid_payload') status = 'conflict';
      errorCode = err.code;
      error = err.message;
    } else if (
      err instanceof DOMException &&
      (err.name === 'AbortError' || err.name === 'TimeoutError')
    ) {
      errorCode = 'network';
      status = 'offline';
      error = 'Sync timed out. Please check your internet connection.';
    } else if (err instanceof TypeError) {
      errorCode = 'network';
      status = 'offline';
      error = 'Network error during sync. Please check your connection.';
    } else if (err instanceof UserError) {
      error = err.message;
    }

    const nextState: SyncState = {
      ...previousState,
      status,
      deviceId,
      lastError: error,
      errorCode,
    };
    await saveSyncState(nextState);

    return {
      ok: false,
      state: nextState,
      result: { ok: false, status, error, errorCode },
      error,
    };
  }
}

export function syncNow(options?: {
  interactive?: boolean;
  direction?: 'both' | 'push' | 'pull';
}): Promise<SyncResponse> {
  // Web Locks queues a second change during an upload, even if it came from
  // another extension page or its debounce timer fired while Drive was slow.
  return withVaultLock(() => performSync(options));
}
