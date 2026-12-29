import { readAccount, saveAccount } from '../../../../packages/account/src/account.ts';
import { decryptPractice, encryptPractice } from '../../../../packages/account/src/journal.ts';
import type { SyncPayload } from '@gloss/core';

export interface Area {
  readonly linkId?: string;
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

// One API snapshot per operation. All reads in a mutation must refer to that
// same version, including read/modify/write operations on several fields.
export async function accountArea(expectedLink?: string): Promise<Area> {
  const snapshot = await readAccount(expectedLink);
  const { data } = snapshot;
  const record: Record<string, unknown> = {
    savedWords: data.savedWords,
    glossLearningStats: data.stats,
    settings: data.settings,
    glossHistoryEntries: data.history ?? [],
    searchHistory: data.history?.map((item) => item.word) ?? [],
  };
  return {
    linkId: snapshot.linkId,
    async get(keys) {
      if (keys.includes('glossPracticeVault') && data.practice?.length) {
        record.glossPracticeVault = await encryptPractice(data.practice);
      }
      return record;
    },
    async set(changes) {
      const next: SyncPayload = {
        ...data,
        meta: { ...data.meta, lastModifiedAt: Date.now() },
      };
      if ('savedWords' in changes)
        next.savedWords = changes.savedWords as SyncPayload['savedWords'];
      if ('glossLearningStats' in changes)
        next.stats = changes.glossLearningStats as SyncPayload['stats'];
      if ('settings' in changes) next.settings = changes.settings as SyncPayload['settings'];
      if ('glossHistoryEntries' in changes)
        next.history = changes.glossHistoryEntries as SyncPayload['history'];
      if ('glossHistoryClearedAt' in changes)
        next.meta.historyClearedAt = changes.glossHistoryClearedAt as number;
      if ('glossPracticeVault' in changes)
        next.practice = await decryptPractice(changes.glossPracticeVault as string);
      await saveAccount({ ...snapshot, data: next });
    },
  };
}
