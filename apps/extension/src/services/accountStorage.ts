import { readAccount, saveAccount } from '../../../../packages/account/src/account.ts';
import {
  decryptPractice,
  encryptPractice,
  type PracticeSession,
  type SyncPayload,
  type SavedWord,
} from '@gloss/core';

type Changes = Record<string, unknown>;

export interface Area {
  readonly journal?: {
    sessions: PracticeSession[];
    commit(changes: Changes, sessions: PracticeSession[]): Promise<void>;
  };
  readonly linkId?: string;
  findWord?(lowerKey: string): SavedWord | undefined;
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

export function readPractice(db: Area, stored: Changes) {
  return db.journal?.sessions ?? decryptPractice(stored.glossPracticeVault as string | undefined);
}

export async function saveWithPractice(db: Area, changes: Changes, sessions: PracticeSession[]) {
  if (db.journal) return db.journal.commit(changes, sessions);
  await db.set({ ...changes, glossPracticeVault: await encryptPractice(sessions) });
}

const activeWords = new WeakMap<SavedWord[], Map<string, SavedWord>>();
function findWord(words: SavedWord[], key: string) {
  let index = activeWords.get(words);
  if (!index) {
    index = new Map();
    for (const word of words) {
      const name = word.word.trim().toLowerCase();
      if (!word.deletedAt && !index.has(name)) index.set(name, word);
    }
    activeWords.set(words, index);
  }
  return index.get(key);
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
  async function commit(changes: Changes, practice = data.practice) {
    const next: SyncPayload = {
      ...data,
      practice,
      meta: { ...data.meta, lastModifiedAt: Date.now() },
    };
    if ('savedWords' in changes) next.savedWords = changes.savedWords as SyncPayload['savedWords'];
    if ('glossLearningStats' in changes)
      next.stats = changes.glossLearningStats as SyncPayload['stats'];
    if ('settings' in changes) next.settings = changes.settings as SyncPayload['settings'];
    if ('glossHistoryEntries' in changes)
      next.history = changes.glossHistoryEntries as SyncPayload['history'];
    if ('glossHistoryClearedAt' in changes)
      next.meta.historyClearedAt = changes.glossHistoryClearedAt as number;
    await saveAccount({ ...snapshot, data: next });
  }
  return {
    linkId: snapshot.linkId,
    findWord: (key) => findWord(data.savedWords, key),
    journal: { sessions: data.practice ?? [], commit },
    async get() {
      return record;
    },
    set: (changes) => commit(changes),
  };
}
