import { lookupBatch } from './lookupBatch.ts';
import { matchingContext } from './selectionContext.ts';
import { UserError } from '@gloss/core/errors';
import { accounts } from '../../../../packages/account/src/account.ts';
import { accountArea, readPractice, saveWithPractice, type Area } from './accountStorage.ts';
import {
  cleanSourceUrl,
  entryToSavedWord,
  getPhoneticText,
  sanitizeWord,
  type SaveWordMeta,
} from '@gloss/core/dictionary';
import { getCacheStats, clearDictionaryCache } from './dictionaryCache.ts';
import { fetchWord, fetchWordDetailed } from './dictionaryLookup.ts';
import { normalizeSettings } from './extensionSettings.ts';
import { canUseStorage, withStorageLock } from './extensionRuntime.ts';
import {
  changeDailyGoal,
  deleteWordRecord,
  isWorthRecalling,
  type SavedReview,
  withLegacyGoal,
  mergePractice,
  rateCard,
  sumXp,
  type PracticeSession,
} from '@gloss/core';
import { mergeImport, mergeStats } from '@gloss/core/syncMerge';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS } from '../types/wordType.ts';
import type {
  DictionaryEntry,
  ExtensionSettings,
  LearningStats,
  LookupHistoryEntry,
  SRSRating,
  SavedWord,
} from '../types/wordType.ts';
import { scheduleReview, updateStatsAfterLookup, updateStatsAfterReview } from './srsService.ts';

export * from '@gloss/core/dictionary';
export { getCacheStats, clearDictionaryCache, fetchWord, fetchWordDetailed, normalizeSettings };
export type { FetchWordOptions, FetchWordDetailedResult } from './dictionaryLookup.ts';
export { formatSavedWordsCsv } from './exportService.ts';
export { playAudioInContext, stopAudioInContext } from './pronunciationAudio.ts';

const HISTORY_ENTRIES_KEY = 'glossHistoryEntries';
const LEGACY_HISTORY_KEY = 'searchHistory';
const SAVED_WORDS_KEY = 'savedWords';
const SETTINGS_KEY = 'settings';
const LEARNING_STATS_KEY = 'glossLearningStats';

const MAX_LEGACY_HISTORY_ITEMS = 20;
const MAX_HISTORY_ENTRIES = 50;
const MAX_SAVED_WORDS = 500;
const MAX_TOMBSTONES = 500;

export interface HistoryMeta extends SaveWordMeta {
  partOfSpeech?: string;
  phonetic?: string | null;
}

function normalizeHistoryEntry(item: unknown): LookupHistoryEntry | null {
  if (typeof item === 'string') {
    const cleaned = sanitizeWord(item);
    if (!cleaned) return null;
    return { word: cleaned, lookedUpAt: 0, count: 1 };
  }
  if (item && typeof item === 'object' && typeof (item as LookupHistoryEntry).word === 'string') {
    const entry = item as LookupHistoryEntry;
    const cleaned = sanitizeWord(entry.word);
    if (!cleaned) return null;
    return {
      ...entry,
      word: cleaned,
      lookedUpAt: typeof entry.lookedUpAt === 'number' ? entry.lookedUpAt : 0,
      count: typeof entry.count === 'number' && entry.count > 0 ? entry.count : 1,
    };
  }
  return null;
}

// The popup requests settings, history and words together. Coalesce only
// simultaneous reads. Mutations always load a fresh server revision.
let reading: Promise<Area> | undefined;
async function readArea(): Promise<Area> {
  if (!accounts) return chrome.storage.local;
  return (reading ??= accountArea().finally(() => {
    reading = undefined;
  }));
}
type LookupResult = { saved: boolean; savedAt?: number; linkId?: string; review?: SavedReview };
const lookups = lookupBatch<LookupResult>((link, apply) =>
  withStorageLock('account', async () => apply(await accountArea(link))),
);
function mutate<T>(
  key: string,
  fn: (db: Area) => Promise<T>,
  { withStats, linkId }: { withStats?: boolean; linkId?: string } = {},
): Promise<T> {
  if (accounts) {
    lookups.separate();
    return withStorageLock('account', async () => fn(await accountArea(linkId)));
  }
  return withStorageLock(key, () =>
    withStats
      ? withStorageLock(LEARNING_STATS_KEY, () => fn(chrome.storage.local))
      : fn(chrome.storage.local),
  );
}

export const getLookupHistoryEntries = async (db?: Area): Promise<LookupHistoryEntry[]> => {
  if (!canUseStorage()) return [];
  try {
    const result = await (db ?? (await readArea())).get([HISTORY_ENTRIES_KEY, LEGACY_HISTORY_KEY]);
    if (Array.isArray(result[HISTORY_ENTRIES_KEY]) && result[HISTORY_ENTRIES_KEY].length > 0) {
      return result[HISTORY_ENTRIES_KEY].map(normalizeHistoryEntry).filter(
        (item): item is LookupHistoryEntry => item !== null,
      );
    }
    if (Array.isArray(result[LEGACY_HISTORY_KEY])) {
      return result[LEGACY_HISTORY_KEY].map(normalizeHistoryEntry).filter(
        (item): item is LookupHistoryEntry => item !== null,
      );
    }
    return [];
  } catch (error) {
    if (accounts) throw error;
    return [];
  }
};

const getSearchHistory = async (db?: Area): Promise<string[]> => {
  if (!canUseStorage()) return [];
  try {
    const result = await (db ?? (await readArea())).get(LEGACY_HISTORY_KEY);
    return Array.isArray(result[LEGACY_HISTORY_KEY])
      ? result[LEGACY_HISTORY_KEY].filter((item): item is string => typeof item === 'string')
      : [];
  } catch (error) {
    if (accounts) throw error;
    return [];
  }
};

// The popup, right-click menu and content scripts can hold different snapshots
// of the preference. Check it at the write boundary, including on a re-save.
async function captureContext(
  db: Area,
  meta?: Pick<SaveWordMeta, 'sourceUrl' | 'sourceTitle' | 'contextSentence' | 'mediaTime'>,
) {
  try {
    const result = await db.get(SETTINGS_KEY);
    const settings = result[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined;
    if (settings?.saveContextSentence === false) return null;
  } catch (error) {
    if (accounts) throw error;
    return null;
  }
  return {
    sourceUrl: cleanSourceUrl(meta?.sourceUrl, meta?.mediaTime),
    sourceTitle: meta?.sourceTitle?.slice(0, 500),
    contextSentence: meta?.contextSentence?.slice(0, 16_000),
  };
}

// A lookup counts only when the dictionary returned a definition. Return the
// saved state and due review from the same revision that recorded the lookup.
async function recordLookup(
  rawWord: string,
  meta?: HistoryMeta,
  { bookmark, linkId }: { bookmark?: DictionaryEntry; linkId?: string } = {},
) {
  const cleaned = sanitizeWord(rawWord);
  if (!cleaned || !canUseStorage()) throw new UserError('Could not record this lookup.');
  const write = async (db: Area) => {
    const lowerKey = cleaned.toLowerCase();
    const existingEntries = await getLookupHistoryEntries(db);
    const previous = existingEntries.find((item) => item.word.toLowerCase() === lowerKey);
    const context = await captureContext(db, meta);
    const sourceUrl = context?.sourceUrl ?? previous?.sourceUrl;
    const sourceTitle = context?.sourceTitle ?? previous?.sourceTitle;
    const now = Date.now();

    // Preserve proper casing: prefer incoming casing if it has uppercase letters, else previous.
    const hasMixedCase = cleaned !== lowerKey;
    const displayWord = hasMixedCase ? cleaned : (previous?.word ?? cleaned);

    const updatedEntry: LookupHistoryEntry = {
      word: displayWord,
      lookedUpAt: now,
      count: (previous?.count ?? 0) + 1,
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(sourceTitle ? { sourceTitle } : {}),
      ...((meta?.partOfSpeech ?? previous?.partOfSpeech)
        ? { partOfSpeech: meta?.partOfSpeech ?? previous?.partOfSpeech }
        : {}),
      ...(meta?.phonetic !== undefined
        ? { phonetic: meta.phonetic }
        : previous?.phonetic !== undefined
          ? { phonetic: previous.phonetic }
          : {}),
    };

    const nextEntries = [
      updatedEntry,
      ...existingEntries.filter((item) => item.word.toLowerCase() !== lowerKey),
    ].slice(0, MAX_HISTORY_ENTRIES);

    const existingLegacy = await getSearchHistory(db);
    const nextLegacy = [
      displayWord,
      ...existingLegacy.filter((w) => w.toLowerCase() !== lowerKey),
    ].slice(0, MAX_LEGACY_HISTORY_ITEMS);

    const item = await activeWord(db, lowerKey);
    const save = bookmark && !item;
    const stats = await getLearningStats(db);
    let review: SavedReview | undefined;
    if (
      item &&
      !bookmark &&
      isWorthRecalling(item, now) &&
      (await getSettings(db)).reviewOnLookup
    ) {
      const { word, savedAt, definition, partOfSpeech, contextSentence } = item;
      review = {
        word,
        savedAt,
        definition,
        partOfSpeech,
        contextSentence: matchingContext(word, contextSentence),
      };
    }
    await db.set({
      [HISTORY_ENTRIES_KEY]: nextEntries,
      [LEGACY_HISTORY_KEY]: nextLegacy,
      [LEARNING_STATS_KEY]: updateStatsAfterLookup(stats, now),
      ...(save
        ? { [SAVED_WORDS_KEY]: addBookmark(await getAllSavedWordsRaw(db), bookmark, meta, context) }
        : {}),
    });
    return { saved: !!item || !!bookmark, savedAt: item?.savedAt, linkId: db.linkId, review };
  };
  if (accounts && !bookmark && linkId) return lookups.add(linkId, write);
  const record = () => mutate(HISTORY_ENTRIES_KEY, write, { withStats: true, linkId });
  return bookmark && !accounts ? withStorageLock(SAVED_WORDS_KEY, record) : record();
}

const removeSearchFromHistory = async (word: string): Promise<string[]> => {
  if (!canUseStorage()) return [];
  return mutate(HISTORY_ENTRIES_KEY, async (db) => {
    const key = word.trim().toLowerCase();
    const existingEntries = await getLookupHistoryEntries(db);
    const nextEntries = existingEntries.filter((item) => item.word.toLowerCase() !== key);

    const existingLegacy = await getSearchHistory(db);
    const nextLegacy = existingLegacy.filter((w) => w.toLowerCase() !== key);

    await db.set({
      [HISTORY_ENTRIES_KEY]: nextEntries,
      [LEGACY_HISTORY_KEY]: nextLegacy,
    });
    return nextLegacy;
  });
};

const clearSearchHistory = async (): Promise<void> => {
  if (!canUseStorage()) return;
  await mutate(HISTORY_ENTRIES_KEY, async (db) => {
    await db.set({
      [HISTORY_ENTRIES_KEY]: [],
      [LEGACY_HISTORY_KEY]: [],
      glossHistoryClearedAt: Date.now(),
    });
  });
};

const getSettings = async (db?: Area): Promise<ExtensionSettings> => {
  if (!canUseStorage()) return DEFAULT_SETTINGS;
  try {
    const result = await (db ?? (await readArea())).get(SETTINGS_KEY);
    return normalizeSettings(result[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined);
  } catch (error) {
    if (accounts) throw error;
    return DEFAULT_SETTINGS;
  }
};

const saveSettings = async (patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> => {
  return mutate(SETTINGS_KEY, async (db) => {
    const current = await getSettings(db);
    const next = normalizeSettings({
      ...current,
      ...patch,
      updatedAt: Date.now(),
    });
    if (canUseStorage()) {
      await db.set({ [SETTINGS_KEY]: next });
    }
    return next;
  });
};

function capSavedWordList(raw: SavedWord[]): SavedWord[] {
  if (accounts) return raw;
  const active = raw
    .filter((item) => !item.deletedAt)
    .sort((a, b) => (b.updatedAt ?? b.savedAt ?? 0) - (a.updatedAt ?? a.savedAt ?? 0))
    .slice(0, MAX_SAVED_WORDS);

  const tombstones = raw
    .filter((item) => Boolean(item.deletedAt))
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
    .slice(0, MAX_TOMBSTONES);

  return [...active, ...tombstones];
}

export const getAllSavedWordsRaw = async (db?: Area): Promise<SavedWord[]> => {
  if (!canUseStorage()) return [];
  try {
    const result = await (db ?? (await readArea())).get(SAVED_WORDS_KEY);
    if (!Array.isArray(result[SAVED_WORDS_KEY])) return [];
    return result[SAVED_WORDS_KEY].filter(
      (item): item is SavedWord =>
        Boolean(item) && typeof item === 'object' && typeof (item as SavedWord).word === 'string',
    );
  } catch (error) {
    if (accounts) throw error;
    return [];
  }
};

const getSavedWords = async (): Promise<SavedWord[]> => {
  const all = await getAllSavedWordsRaw();
  return all.filter((item) => !item.deletedAt);
};

function addBookmark(
  raw: SavedWord[],
  entry: DictionaryEntry,
  meta: SaveWordMeta | undefined,
  context: Awaited<ReturnType<typeof captureContext>>,
) {
  const item = entryToSavedWord(entry, {
    ...meta,
    sourceUrl: context?.sourceUrl,
    sourceTitle: context?.sourceTitle,
    contextSentence: matchingContext(entry.word, context?.contextSentence),
  });
  // A new capture replaces any old tombstone.
  const key = entry.word.trim().toLowerCase();
  return capSavedWordList([item, ...raw.filter((w) => w.word.trim().toLowerCase() !== key)]);
}

async function activeWord(db: Area, key: string) {
  if (db.findWord) return db.findWord(key);
  return (await getAllSavedWordsRaw(db)).find(
    (item) => !item.deletedAt && item.word.trim().toLowerCase() === key,
  );
}

export async function bookmarkStatus(word: string) {
  const db = await readArea();
  const key = word.trim().toLowerCase();
  const saved = await activeWord(db, key);
  return { saved: !!saved, savedAt: saved?.savedAt, linkId: db.linkId };
}

const toggleSavedWord = async (
  entry: DictionaryEntry,
  // A retry must never remove a word that the first attempt did save.
  { keep, linkId, ...meta }: SaveWordMeta & { keep?: boolean; linkId?: string } = {},
): Promise<{ saved: boolean; savedAt?: number; list: SavedWord[] }> => {
  if (!canUseStorage()) return { saved: false, list: [] };
  return mutate(
    SAVED_WORDS_KEY,
    async (db) => {
      const raw = await getAllSavedWordsRaw(db);
      const key = entry.word.trim().toLowerCase();
      const existingIdx = raw.findIndex((item) => item.word.trim().toLowerCase() === key);
      const now = Date.now();

      let saved: boolean;
      let nextRaw: SavedWord[];

      if (existingIdx >= 0 && !raw[existingIdx].deletedAt) {
        if (keep)
          return {
            saved: true,
            savedAt: raw[existingIdx].savedAt,
            list: raw.filter((item) => !item.deletedAt),
          };
        // Soft-delete with tombstone so cloud sync propagates deletions.
        saved = false;
        nextRaw = capSavedWordList(
          raw.map((item, idx) => (idx === existingIdx ? deleteWordRecord(item, now) : item)),
        );
      } else {
        saved = true;
        const context = await captureContext(db, meta);
        nextRaw = addBookmark(raw, entry, meta, context);
      }

      await db.set({ [SAVED_WORDS_KEY]: nextRaw });
      return {
        saved,
        savedAt: saved ? nextRaw[0]?.savedAt : undefined,
        list: nextRaw.filter((item) => !item.deletedAt),
      };
    },
    { linkId },
  );
};

const removeSavedWord = async (
  word: string,
  savedAt: number,
  linkId?: string,
): Promise<SavedWord[]> => {
  if (!canUseStorage()) return [];
  return mutate(
    SAVED_WORDS_KEY,
    async (db) => {
      const raw = await getAllSavedWordsRaw(db);
      const key = word.trim().toLowerCase();
      const now = Date.now();
      const target = raw.find((item) => item.word.trim().toLowerCase() === key && !item.deletedAt);
      if (!target || target.savedAt !== savedAt)
        throw new UserError('This word changed. Look it up again.');
      const nextRaw = raw.map((item) => (item === target ? deleteWordRecord(item, now) : item));
      const capped = capSavedWordList(nextRaw);
      await db.set({ [SAVED_WORDS_KEY]: capped });
      return capped.filter((item) => !item.deletedAt);
    },
    { linkId },
  );
};

export const updateSavedWord = async (
  word: string,
  patch: Partial<SavedWord>,
): Promise<SavedWord | null> => {
  if (!canUseStorage()) return null;
  return mutate(SAVED_WORDS_KEY, async (db) => {
    const raw = await getAllSavedWordsRaw(db);
    const key = word.trim().toLowerCase();
    const idx = raw.findIndex((item) => item.word.trim().toLowerCase() === key && !item.deletedAt);
    if (idx < 0) return null;

    const now = Date.now();
    const updated: SavedWord = {
      ...raw[idx],
      ...patch,
      word: raw[idx].word,
      updatedAt: now,
    };
    const nextRaw = raw.map((item, i) => (i === idx ? updated : item));
    const capped = capSavedWordList(nextRaw);
    await db.set({ [SAVED_WORDS_KEY]: capped });
    return updated;
  });
};

export async function upsertSavedWords(
  words: SavedWord[],
  stats?: LearningStats,
  practice?: PracticeSession[],
): Promise<SavedWord[]> {
  if (!canUseStorage()) throw new UserError('Wordbook storage is unavailable.');
  return mutate(
    SAVED_WORDS_KEY,
    async (db) => {
      // Read errors must abort the import, never treat them as an empty wordbook.
      const stored = await db.get([SAVED_WORDS_KEY, LEARNING_STATS_KEY, 'glossPracticeVault']);
      const raw = stored[SAVED_WORDS_KEY] ?? [];
      if (!Array.isArray(raw)) throw new UserError('Could not read your existing wordbook.');
      const { merged } = mergeImport(raw, words);
      if (!accounts && merged.filter((item) => !item.deletedAt).length > MAX_SAVED_WORDS) {
        throw new UserError(
          `Import would exceed the ${MAX_SAVED_WORDS}-word limit. No changes made.`,
        );
      }
      const capped = capSavedWordList(merged);
      const current = stored[LEARNING_STATS_KEY] as LearningStats | undefined;
      const changes = {
        [SAVED_WORDS_KEY]: capped,
        ...(stats
          ? { [LEARNING_STATS_KEY]: mergeStats(current ?? DEFAULT_LEARNING_STATS, stats) }
          : {}),
      };
      if (practice?.length) {
        const sessions = mergePractice(await readPractice(db, stored), practice);
        await saveWithPractice(db, changes, sessions);
      } else await db.set(changes);
      return capped.filter((item) => !item.deletedAt);
    },
    { withStats: true },
  );
}

const clearSavedWords = async (): Promise<void> => {
  if (!canUseStorage()) return;
  await mutate(SAVED_WORDS_KEY, async (db) => {
    const raw = await getAllSavedWordsRaw(db);
    const now = Date.now();
    const tombstoned = raw.map((item) => (item.deletedAt ? item : deleteWordRecord(item, now)));
    const capped = capSavedWordList(tombstoned);
    await db.set({ [SAVED_WORDS_KEY]: capped });
  });
};

function readStats(result: Record<string, unknown>) {
  const raw = result[LEARNING_STATS_KEY] as Partial<LearningStats> | undefined;
  return withLegacyGoal(
    { ...DEFAULT_LEARNING_STATS, ...raw },
    (result[SETTINGS_KEY] as Partial<ExtensionSettings>)?.dailyReviewGoal,
  );
}

export const getLearningStats = async (db?: Area): Promise<LearningStats> => {
  if (!canUseStorage()) return { ...DEFAULT_LEARNING_STATS };
  try {
    const result = await (db ?? (await readArea())).get([LEARNING_STATS_KEY, SETTINGS_KEY]);
    return readStats(result);
  } catch (error) {
    if (accounts) throw error;
    return { ...DEFAULT_LEARNING_STATS };
  }
};

export const setDailyGoal = (goal: number) =>
  mutate(LEARNING_STATS_KEY, async (db) => {
    const next = changeDailyGoal(await getLearningStats(db), goal);
    if (canUseStorage()) await db.set({ [LEARNING_STATS_KEY]: next });
    return next;
  });

export const saveLearningStats = async (stats: LearningStats): Promise<LearningStats> => {
  return mutate(LEARNING_STATS_KEY, async (db) => {
    const next: LearningStats = {
      ...DEFAULT_LEARNING_STATS,
      ...stats,
      updatedAt: Date.now(),
    };
    if (canUseStorage()) {
      await db.set({ [LEARNING_STATS_KEY]: next });
    }
    return next;
  });
};

export const recordWordReview = async (
  word: string,
  rating: SRSRating,
  xp?: number,
): Promise<{ word: SavedWord | null; stats: LearningStats; list: SavedWord[] }> => {
  return mutate(
    SAVED_WORDS_KEY,
    async (db) => {
      if (!canUseStorage()) throw new UserError('Could not save this review.');
      const stored = await db.get([SAVED_WORDS_KEY, LEARNING_STATS_KEY, SETTINGS_KEY]);
      const current = readStats(stored);
      const raw = stored[SAVED_WORDS_KEY] as SavedWord[] | undefined;
      if (!Array.isArray(raw)) throw new UserError('Could not read your existing wordbook.');
      const key = word.trim().toLowerCase();
      const item = raw.find((entry) => entry.word.trim().toLowerCase() === key && !entry.deletedAt);
      if (!item) {
        return { word: null, stats: current, list: raw.filter((entry) => !entry.deletedAt) };
      }
      const now = Date.now();
      const updated = { ...item, srs: scheduleReview(item.srs, rating, now), updatedAt: now };
      const list = capSavedWordList(raw.map((entry) => (entry === item ? updated : entry)));
      const stats = updateStatsAfterReview(current, rating, now, { xp });
      // One write lets other extension pages observe the schedule and XP together.
      await db.set({ [SAVED_WORDS_KEY]: list, [LEARNING_STATS_KEY]: stats });
      return { word: updated, stats, list: list.filter((entry) => !entry.deletedAt) };
    },
    { withStats: true },
  );
};

// One recall made on a web page. It joins the same history, schedule and XP as a
// flashcard, and sending the same id twice records it once.
export const reviewSavedWord = async (
  word: string,
  savedAt: number,
  rating: SRSRating,
  id: string,
  ms: number,
  linkId?: string,
): Promise<{ days: number; xp: number }> =>
  mutate(
    SAVED_WORDS_KEY,
    async (db) => {
      const stored = await db.get([
        SAVED_WORDS_KEY,
        LEARNING_STATS_KEY,
        SETTINGS_KEY,
        'glossPracticeVault',
      ]);
      const words = (stored[SAVED_WORDS_KEY] ?? []) as SavedWord[];
      const log = await readPractice(db, stored);
      const target = words.find((w) => w.word === word && w.savedAt === savedAt && !w.deletedAt);
      if (!target) throw new UserError('This word changed. Look it up again.');
      const earlier = log.find((session) => session.id === id);
      if (earlier)
        return {
          days: target.srs?.interval ?? 0,
          xp: earlier.attempts.reduce((sum, a) => sum + (a.xp ?? 0), 0),
        };
      const result = rateCard(undefined, target, words, readStats(stored), rating, Date.now(), {
        ms,
        log,
      });
      await saveWithPractice(
        db,
        {
          [SAVED_WORDS_KEY]: capSavedWordList(result.savedWords),
          [LEARNING_STATS_KEY]: result.stats,
        },
        mergePractice(log, [{ ...result.session, id }]),
      );
      const next = result.savedWords.find((w) => w.word === word && w.savedAt === savedAt);
      return { days: next?.srs?.interval ?? 0, xp: sumXp(result.xp) };
    },
    { withStats: true, linkId },
  );

export function formatEntryForCopy(entry: DictionaryEntry): string {
  const phonetic = getPhoneticText(entry);
  const parts = [phonetic ? `${entry.word} (${phonetic})` : entry.word];
  for (const meaning of (entry.meanings ?? []).slice(0, 3)) {
    const def = meaning.definitions?.[0];
    if (def?.definition) {
      parts.push(`[${meaning.partOfSpeech}] ${def.definition}`);
      if (def.example) parts.push(`  "${def.example}"`);
    }
  }
  return parts.join('\n');
}

export const wordService = {
  fetchWordExplanation: fetchWord,
  fetchWordDetailed,
  fetchWord,
  getSearchHistory,
  recordLookup,
  removeSearchFromHistory,
  clearSearchHistory,
  getLookupHistoryEntries,
  getSettings,
  saveSettings,
  getSavedWords,
  getAllSavedWordsRaw,
  toggleSavedWord,
  removeSavedWord,
  updateSavedWord,
  upsertSavedWords,
  clearSavedWords,
  getCacheStats,
  clearDictionaryCache,
  getLearningStats,
  saveLearningStats,
  setDailyGoal,
  recordWordReview,
  reviewSavedWord,
};
