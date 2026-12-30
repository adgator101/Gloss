import { DriveError, type DriveSnapshot } from './drive.ts';
import { parseSyncPayload } from './schema.ts';
import { mergeSyncPayloads } from './syncMerge.ts';
import { openSyncPayload, sealSyncPayload } from './vault.ts';
import type { VaultBinding } from './syncKeys.ts';
import type { SyncPayload } from './wordType.ts';

export type SyncDirection = 'both' | 'pull' | 'push';

export async function prepareSync(
  local: SyncPayload,
  snapshot: DriveSnapshot,
  ownerId: string,
  binding: VaultBinding | undefined,
  direction: SyncDirection = 'both',
) {
  if (!parseSyncPayload(local)) throw new DriveError('Invalid local sync data. No changes made.');
  if (binding && binding.ownerId !== ownerId)
    throw new DriveError('Use the Google account linked to this wordbook.');
  let key = binding?.key;
  if (!key && (binding || snapshot.format === 'encrypted'))
    throw new DriveError('Unlock encrypted sync in Studio.', 'locked');
  if (key && key.header.ownerId !== ownerId)
    throw new DriveError('The sync key belongs to a different account.');
  if (key && snapshot.format !== 'encrypted' && binding?.setupVersion !== snapshot.version) {
    throw new DriveError('Expected the linked encrypted file. Drive has changed. No changes made.');
  }
  let remote: SyncPayload | null = null;
  if (snapshot.format !== 'new') {
    if (!snapshot.content) throw new DriveError('Enable encryption in the extension first.');
    if (snapshot.format === 'encrypted' && key) {
      const opened = await openSyncPayload(snapshot.content, ownerId, key);
      remote = opened.data;
      key = opened.key;
    } else {
      remote = parseSyncPayload(JSON.parse(snapshot.content));
      if (!remote) throw new DriveError('Invalid Drive wordbook.');
    }
  }
  // Migration must preserve both wordbooks even if invoked by a push request.
  const migrating = !!key && snapshot.format === 'legacy';
  const result =
    remote && (direction !== 'push' || migrating)
      ? mergeSyncPayloads(local, remote)
      : { payload: structuredClone(local), added: 0, updated: 0, deleted: 0 };
  if (result.payload.savedWords.filter((item) => !item.deletedAt).length > 500) {
    throw new DriveError('Sync would exceed the extension’s 500-word limit. No changes made.');
  }
  result.payload.meta.lastSyncedAt = Date.now();
  const mode = key ? (migrating ? 'migrate' : 'encrypted') : 'legacy';
  // Standalone Studio does not edit extension history or preferences.
  if (remote && (direction !== 'push' || migrating)) {
    if (!local.settings) result.payload.settings = remote.settings;
    if (!local.history) result.payload.history = remote.history;
  }
  // A legacy extension may still sync ordinary words and aggregate counters.
  // Individual practice sessions are only ever transported inside a vault.
  if (!key) delete result.payload.practice;
  const unchanged =
    remote &&
    !migrating &&
    direction === 'both' &&
    JSON.stringify(parseSyncPayload({ ...result.payload, meta: remote.meta })) ===
      JSON.stringify(remote);
  const content =
    direction === 'pull' || unchanged
      ? undefined
      : key
        ? await sealSyncPayload(result.payload, key)
        : JSON.stringify(result.payload);
  return { ...result, content, mode, downloaded: remote?.savedWords.length ?? 0 } as const;
}
