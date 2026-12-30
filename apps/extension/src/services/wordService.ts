import { lookupBatch } from './lookupBatch.ts';
import { matchingContext } from './selectionContext.ts';
import { UserError } from '@gloss/core/errors';
import { accounts } from '../../../../packages/account/src/account.ts';
import { accountArea, readPractice, saveWithPractice, type Area } from './accountStorage.ts';
import {
  baseForm,
  buildLookupCandidates,
  cleanSourceUrl,
  entryToSavedWord,
  getPhoneticText,
  MAX_WORD_LENGTH,
  normalizeAudioUrl,
  preferAccent,
  sanitizeWord,
  type SaveWordMeta,
} from '@gloss/core/dictionary';
import {
  MAX_SUGGESTIONS,
  normalizeDatamuse,
  normalizeFreeDictionary,
  normalizeWiktionary,
} from '@gloss/core/dictionarySources';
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
export * from '@gloss/core/dictionary';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS } from '../types/wordType.ts';
import type {
  APIErrorResponse,
  AccentPreference,
  CacheStats,
  DictionaryCacheEntry,
  DictionaryEntry,
  DictionaryResponse,
  DictionarySource,
  DoubleClickMode,
  ExtensionSettings,
  FontSizeOption,
  LearningStats,
  LookupHistoryEntry,
  SRSRating,
  SavedWord,
  ThemeMode,
} from '../types/wordType.ts';
import { formatSavedWordsCsv as exportFormatSavedWordsCsv } from './exportService.ts';
import { scheduleReview, updateStatsAfterLookup, updateStatsAfterReview } from './srsService.ts';

const FREE_DICTIONARY_API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const WIKTIONARY_API_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const DATAMUSE_API_URL = 'https://api.datamuse.com/words';

const FREE_DICT_TIMEOUT_MS = 6_000;
const WIKTIONARY_TIMEOUT_MS = 5_000;
const DATAMUSE_TIMEOUT_MS = 4_000;
const AUDIO_TIMEOUT_MS = 15_000;

const DICT_CACHE_KEY = 'glossDictCache';
const HISTORY_ENTRIES_KEY = 'glossHistoryEntries';
const LEGACY_HISTORY_KEY = 'searchHistory';
const SAVED_WORDS_KEY = 'savedWords';
const SETTINGS_KEY = 'settings';
const LEARNING_STATS_KEY = 'glossLearningStats';

const MAX_CACHE_ENTRIES = 150;
const CACHE_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CACHE_NOT_FOUND_TTL_MS = 10 * 60 * 1000; // 10 minutes

const MAX_LEGACY_HISTORY_ITEMS = 20;
const MAX_HISTORY_ENTRIES = 50;
const MAX_SAVED_WORDS = 500;
const MAX_TOMBSTONES = 500;

export interface FetchWordOptions {
  bypassCache?: boolean;
  preferredAccent?: AccentPreference;
  // Set while following “past of …” to its base, so it is followed once.
  exact?: boolean;
}

export interface FetchWordDetailedResult {
  data: DictionaryResponse;
  source: DictionarySource;
  cached: boolean;
}

export interface HistoryMeta extends SaveWordMeta {
  partOfSpeech?: string;
  phonetic?: string | null;
}

interface StoredDictCache {
  entries: Record<string, DictionaryCacheEntry>;
  hits: number;
  misses: number;
}

const storageLocks = new Map<string, Promise<unknown>>();

function withStorageLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (
    globalThis.navigator?.locks &&
    ['chrome-extension:', 'moz-extension:'].includes(globalThis.location?.protocol)
  ) {
    return navigator.locks.request('gloss-storage-' + key, fn);
  }
  const prev = storageLocks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  const tail = next.catch(() => undefined);
  storageLocks.set(key, tail);
  void tail.finally(() => {
    if (storageLocks.get(key) === tail) {
      storageLocks.delete(key);
    }
  });
  return next;
}

function canUseStorage(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id && chrome.storage?.local);
  } catch {
    return false;
  }
}

function createTimedSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timed out', 'AbortError'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

let volatileCache: StoredDictCache = { entries: {}, hits: 0, misses: 0 };
async function readDictCache(): Promise<StoredDictCache> {
  if (accounts) return volatileCache;
  if (!canUseStorage()) return { entries: {}, hits: 0, misses: 0 };
  try {
    const result = await chrome.storage.local.get(DICT_CACHE_KEY);
    const raw = result[DICT_CACHE_KEY] as Partial<StoredDictCache> | undefined;
    if (!raw || typeof raw !== 'object') {
      return { entries: {}, hits: 0, misses: 0 };
    }
    const entries: Record<string, DictionaryCacheEntry> = {};
    if (raw.entries && typeof raw.entries === 'object') {
      for (const [k, v] of Object.entries(raw.entries)) {
        if (v && typeof v === 'object' && 'data' in v && typeof v.expiresAt === 'number') {
          entries[k] = v;
        }
      }
    }
    return {
      entries,
      hits: typeof raw.hits === 'number' && Number.isFinite(raw.hits) ? raw.hits : 0,
      misses: typeof raw.misses === 'number' && Number.isFinite(raw.misses) ? raw.misses : 0,
    };
  } catch {
    return { entries: {}, hits: 0, misses: 0 };
  }
}

async function writeDictCache(cache: StoredDictCache): Promise<void> {
  if (accounts) {
    volatileCache = cache;
    return;
  }
  if (!canUseStorage()) return;
  await chrome.storage.local.set({ [DICT_CACHE_KEY]: cache });
}

function pruneAndCapCache(
  entries: Record<string, DictionaryCacheEntry>,
  now: number,
): Record<string, DictionaryCacheEntry> {
  const fresh: Record<string, DictionaryCacheEntry> = {};
  for (const [k, v] of Object.entries(entries)) {
    if (v.expiresAt > now) {
      fresh[k] = v;
    }
  }
  const keys = Object.keys(fresh);
  if (keys.length > MAX_CACHE_ENTRIES) {
    const toDrop = keys.length - MAX_CACHE_ENTRIES;
    for (let i = 0; i < toDrop; i++) {
      delete fresh[keys[i]];
    }
  }
  return fresh;
}

async function getCachedLookup(wordKey: string): Promise<DictionaryCacheEntry | null> {
  if (!canUseStorage()) return null;
  return withStorageLock(DICT_CACHE_KEY, async () => {
    const cache = await readDictCache();
    const now = Date.now();
    const entry = Object.hasOwn(cache.entries, wordKey) ? cache.entries[wordKey] : undefined;

    if (!entry || entry.expiresAt <= now) {
      if (entry) {
        delete cache.entries[wordKey];
      }
      cache.misses += 1;
      cache.entries = pruneAndCapCache(cache.entries, now);
      await writeDictCache(cache);
      return null;
    }

    // Refresh LRU order by deleting and re-inserting at the end.
    delete cache.entries[wordKey];
    const updated: DictionaryCacheEntry = {
      ...entry,
      hitCount: (entry.hitCount ?? 0) + 1,
    };
    cache.entries[wordKey] = updated;
    cache.hits += 1;
    await writeDictCache(cache);
    return updated;
  });
}

async function setCachedLookup(
  wordKey: string,
  data: DictionaryResponse,
  source: DictionarySource,
): Promise<void> {
  if (!canUseStorage()) return;
  const isHit = Array.isArray(data) && data.length > 0;
  const now = Date.now();
  const ttl = isHit ? CACHE_HIT_TTL_MS : CACHE_NOT_FOUND_TTL_MS;

  await withStorageLock(DICT_CACHE_KEY, async () => {
    const cache = await readDictCache();
    delete cache.entries[wordKey];
    cache.entries[wordKey] = {
      key: wordKey,
      data,
      source,
      cachedAt: now,
      expiresAt: now + ttl,
      hitCount: 0,
    };
    cache.entries = pruneAndCapCache(cache.entries, now);
    await writeDictCache(cache);
  });
}

export async function getCacheStats(): Promise<CacheStats> {
  if (!canUseStorage()) return { entries: 0, approxBytes: 0, hits: 0, misses: 0 };
  const cache = await readDictCache();
  const now = Date.now();
  const active = pruneAndCapCache(cache.entries, now);
  const serialized = JSON.stringify(active);
  const approxBytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(serialized).byteLength
      : serialized.length * 2;
  return {
    entries: Object.keys(active).length,
    approxBytes,
    hits: cache.hits,
    misses: cache.misses,
  };
}

export async function clearDictionaryCache(): Promise<void> {
  if (!canUseStorage()) return;
  await withStorageLock(DICT_CACHE_KEY, async () => {
    if (accounts) {
      volatileCache = { entries: {}, hits: 0, misses: 0 };
      return;
    }
    await chrome.storage.local.remove(DICT_CACHE_KEY);
  });
}

async function fetchFreeDictionaryCandidate(
  word: string,
  externalSignal?: AbortSignal,
): Promise<
  { status: 'found'; entries: DictionaryEntry[] } | { status: 'not_found'; error: APIErrorResponse }
> {
  const { signal, cleanup, didTimeout } = createTimedSignal(FREE_DICT_TIMEOUT_MS, externalSignal);
  try {
    const response = await fetch(`${FREE_DICTIONARY_API_URL}${encodeURIComponent(word)}`, {
      signal,
    });

    if (response.status === 429) {
      throw new Error('Too many requests. Please wait a moment and try again.');
    }

    if (!response.ok && response.status !== 404) {
      throw new Error(`Dictionary service returned an error (${response.status}).`);
    }

    return normalizeFreeDictionary(word, await response.json());
  } catch (error) {
    if (isAbortError(error) && didTimeout()) {
      throw new Error('Free Dictionary request timed out.', { cause: error });
    }
    throw error;
  } finally {
    cleanup();
  }
}

async function fetchWiktionaryCandidate(
  word: string,
  externalSignal?: AbortSignal,
): Promise<DictionaryEntry[] | null> {
  const { signal, cleanup, didTimeout } = createTimedSignal(WIKTIONARY_TIMEOUT_MS, externalSignal);
  try {
    const response = await fetch(`${WIKTIONARY_API_URL}${encodeURIComponent(word)}`, {
      signal,
      headers: { Accept: 'application/json' },
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Wiktionary returned an error (${response.status}).`);
    }

    return normalizeWiktionary(word, await response.json());
  } catch (error) {
    if (isAbortError(error) && didTimeout()) {
      throw new Error('Wiktionary request timed out.', { cause: error });
    }
    throw error;
  } finally {
    cleanup();
  }
}

async function fetchDatamuse(
  word: string,
  externalSignal?: AbortSignal,
): Promise<{ entries: DictionaryEntry[] | null; suggestions: string[] }> {
  const { signal, cleanup, didTimeout } = createTimedSignal(DATAMUSE_TIMEOUT_MS, externalSignal);
  try {
    const url = `${DATAMUSE_API_URL}?sp=${encodeURIComponent(word)}&md=d&max=${MAX_SUGGESTIONS}`;
    const response = await fetch(url, { signal });

    if (!response.ok) {
      throw new Error(`Datamuse returned an error (${response.status}).`);
    }

    return normalizeDatamuse(word, await response.json());
  } catch (error) {
    if (isAbortError(error) && didTimeout()) {
      throw new Error('Datamuse request timed out.', { cause: error });
    }
    throw error;
  } finally {
    cleanup();
  }
}

async function fetchDatamuseSuggestions(
  word: string,
  externalSignal?: AbortSignal,
): Promise<string[]> {
  const { signal, cleanup } = createTimedSignal(DATAMUSE_TIMEOUT_MS, externalSignal);
  try {
    const url = `${DATAMUSE_API_URL}?sl=${encodeURIComponent(word)}&max=${MAX_SUGGESTIONS}`;
    const response = await fetch(url, { signal });
    if (!response.ok) return [];
    return normalizeDatamuse(word, await response.json()).suggestions;
  } catch {
    return [];
  } finally {
    cleanup();
  }
}

const lookupWord = async (
  rawWord: string,
  signal?: AbortSignal,
  options?: FetchWordOptions,
): Promise<FetchWordDetailedResult> => {
  const word = sanitizeWord(rawWord);
  if (!word) {
    throw new UserError('Please select or type a valid word.');
  }
  if (word.length > MAX_WORD_LENGTH) {
    throw new UserError('Selection is too long. Please select a single word or short phrase.');
  }

  const cacheKey = word.toLowerCase();
  if (!options?.bypassCache) {
    const cached = await getCachedLookup(cacheKey);
    if (cached) {
      return {
        data: cached.data,
        source: 'cache',
        cached: true,
      };
    }
  }

  const candidates = buildLookupCandidates(word);
  let lastNotFound: APIErrorResponse | null = null;
  let lastTransientError: Error | null = null;
  let hadConfirmedNotFound = false;

  const ensureNotAborted = () => {
    if (signal?.aborted) {
      throw new DOMException('Lookup cancelled.', 'AbortError');
    }
  };

  // 1. Free Dictionary API (per-candidate 6s timeout)
  for (const candidate of candidates) {
    ensureNotAborted();
    try {
      const res = await fetchFreeDictionaryCandidate(candidate, signal);
      if (res.status === 'found') {
        await setCachedLookup(cacheKey, res.entries, 'free-dictionary');
        return {
          data: res.entries,
          source: 'free-dictionary',
          cached: false,
        };
      }
      hadConfirmedNotFound = true;
      lastNotFound = res.error;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastTransientError = error instanceof Error ? error : new Error('Dictionary lookup failed.');
    }
  }

  // 2. Wiktionary REST API fallback (5s timeout, try original + lower/first stem)
  const wiktCandidates = candidates.slice(0, 2);
  for (const candidate of wiktCandidates) {
    ensureNotAborted();
    try {
      const entries = await fetchWiktionaryCandidate(candidate, signal);
      const base = !options?.exact && entries && baseForm(entries);
      if (base && base.toLowerCase() !== candidate.toLowerCase()) {
        const found = await lookupWord(base, signal, { ...options, exact: true });
        if (Array.isArray(found.data)) {
          await setCachedLookup(cacheKey, found.data, 'wiktionary');
          return found;
        }
      }
      if (entries && entries.length > 0) {
        await setCachedLookup(cacheKey, entries, 'wiktionary');
        return {
          data: entries,
          source: 'wiktionary',
          cached: false,
        };
      }
      hadConfirmedNotFound = true;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastTransientError = error instanceof Error ? error : new Error('Wiktionary lookup failed.');
    }
  }

  // 3. Datamuse fallback + spelling suggestions (4s timeout)
  let suggestions: string[] = [];
  for (const candidate of wiktCandidates) {
    ensureNotAborted();
    try {
      const dm = await fetchDatamuse(candidate, signal);
      if (dm.entries && dm.entries.length > 0) {
        await setCachedLookup(cacheKey, dm.entries, 'datamuse');
        return {
          data: dm.entries,
          source: 'datamuse',
          cached: false,
        };
      }
      hadConfirmedNotFound = true;
      if (dm.suggestions.length > 0 && suggestions.length === 0) {
        suggestions = dm.suggestions;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      lastTransientError = error instanceof Error ? error : new Error('Datamuse lookup failed.');
    }
  }

  // If every single source suffered transient network/5xx/timeout errors, do NOT cache!
  if (!hadConfirmedNotFound && lastTransientError) {
    if (lastTransientError instanceof TypeError) {
      throw new UserError('Network error. Please check your internet connection.', 'offline');
    }
    throw lastTransientError;
  }

  if (suggestions.length === 0 && !signal?.aborted) {
    suggestions = await fetchDatamuseSuggestions(word, signal);
  }

  const notFound: APIErrorResponse = {
    title: lastNotFound?.title ?? 'No Definitions Found',
    message: lastNotFound?.message ?? `We couldn't find a definition for "${word}".`,
    resolution:
      lastNotFound?.resolution ?? 'Try checking the spelling or search Wiktionary / Google below.',
    queriedWord: word,
    ...(suggestions.length > 0 ? { suggestions } : {}),
  };

  // Only cache confirmed not-found responses when no transient errors occurred
  if (!lastTransientError) {
    await setCachedLookup(cacheKey, notFound, 'free-dictionary');
  }

  return {
    data: notFound,
    source: 'free-dictionary',
    cached: false,
  };
};

export async function fetchWordDetailed(
  rawWord: string,
  signal?: AbortSignal,
  options?: FetchWordOptions,
): Promise<FetchWordDetailedResult> {
  const result = await lookupWord(rawWord, signal, options);
  return { ...result, data: preferAccent(result.data, options?.preferredAccent) };
}

const fetchWordExplanation = async (
  rawWord: string,
  signal?: AbortSignal,
  options?: FetchWordOptions,
): Promise<DictionaryResponse> => {
  const result = await fetchWordDetailed(rawWord, signal, options);
  return result.data;
};

export const fetchWord = fetchWordExplanation;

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
    const result = await (db ?? (await readArea())).get(SETTINGS_KEY);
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

export function normalizeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const doubleClickMode: DoubleClickMode =
    raw?.doubleClickMode === 'off' ||
    raw?.doubleClickMode === 'alt' ||
    raw?.doubleClickMode === 'always'
      ? raw.doubleClickMode
      : DEFAULT_SETTINGS.doubleClickMode;

  const theme: ThemeMode =
    raw?.theme === 'auto' || raw?.theme === 'light' || raw?.theme === 'dark'
      ? raw.theme
      : DEFAULT_SETTINGS.theme;

  const preferredAccent: AccentPreference =
    raw?.preferredAccent === 'us' ||
    raw?.preferredAccent === 'uk' ||
    raw?.preferredAccent === 'au' ||
    raw?.preferredAccent === 'any'
      ? raw.preferredAccent
      : (DEFAULT_SETTINGS.preferredAccent ?? 'any');

  const fontSize: FontSizeOption =
    raw?.fontSize === 'sm' || raw?.fontSize === 'md' || raw?.fontSize === 'lg'
      ? raw.fontSize
      : (DEFAULT_SETTINGS.fontSize ?? 'md');

  const showSynonymsCount =
    typeof raw?.showSynonymsCount === 'number' && Number.isFinite(raw.showSynonymsCount)
      ? Math.max(0, Math.min(20, Math.round(raw.showSynonymsCount)))
      : (DEFAULT_SETTINGS.showSynonymsCount ?? 5);

  const dailyReviewGoal =
    typeof raw?.dailyReviewGoal === 'number' && Number.isFinite(raw.dailyReviewGoal)
      ? Math.max(1, Math.min(200, Math.round(raw.dailyReviewGoal)))
      : (DEFAULT_SETTINGS.dailyReviewGoal ?? 10);

  const googleClientId =
    typeof raw?.googleClientId === 'string' && raw.googleClientId.trim().length > 0
      ? raw.googleClientId.trim()
      : undefined;

  return {
    showSelectionButton:
      typeof raw?.showSelectionButton === 'boolean'
        ? raw.showSelectionButton
        : DEFAULT_SETTINGS.showSelectionButton,
    doubleClickMode,
    subtitleModeEnabled:
      typeof raw?.subtitleModeEnabled === 'boolean'
        ? raw.subtitleModeEnabled
        : DEFAULT_SETTINGS.subtitleModeEnabled,
    autoPauseVideo:
      typeof raw?.autoPauseVideo === 'boolean'
        ? raw.autoPauseVideo
        : DEFAULT_SETTINGS.autoPauseVideo,
    theme,
    autoSync:
      typeof raw?.autoSync === 'boolean' ? raw.autoSync : (DEFAULT_SETTINGS.autoSync ?? false),
    preferredAccent,
    ttsFallback:
      typeof raw?.ttsFallback === 'boolean'
        ? raw.ttsFallback
        : (DEFAULT_SETTINGS.ttsFallback ?? true),
    fontSize,
    saveContextSentence:
      typeof raw?.saveContextSentence === 'boolean'
        ? raw.saveContextSentence
        : (DEFAULT_SETTINGS.saveContextSentence ?? true),
    reviewOnLookup: raw?.reviewOnLookup !== false,
    showSynonymsCount,
    compactMode:
      typeof raw?.compactMode === 'boolean'
        ? raw.compactMode
        : (DEFAULT_SETTINGS.compactMode ?? false),
    dailyReviewGoal,
    ...(googleClientId ? { googleClientId } : {}),
    ...(typeof raw?.updatedAt === 'number' ? { updatedAt: raw.updatedAt } : {}),
  };
}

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

export function formatSavedWordsCsv(words: SavedWord[]): string {
  return exportFormatSavedWordsCsv(words);
}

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

let activeAudio: HTMLAudioElement | null = null;
let finishActiveAudio: ((result: { success: boolean; error?: string }) => void) | null = null;

export function stopAudioInContext(): void {
  if (finishActiveAudio) {
    const finish = finishActiveAudio;
    finishActiveAudio = null;
    finish({ success: false, error: 'interrupted' });
  }
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    try {
      activeAudio.pause();
    } catch {
      // Ignore pause errors during teardown.
    }
    activeAudio.src = '';
    try {
      activeAudio.load();
    } catch {
      // Ignore load errors during teardown.
    }
    activeAudio = null;
  }
}

export function playAudioInContext(url: string): Promise<{ success: boolean; error?: string }> {
  const normalized = normalizeAudioUrl(url);
  if (!normalized) {
    return Promise.resolve({ success: false, error: 'Invalid audio URL.' });
  }

  if (typeof Audio === 'undefined') {
    return Promise.resolve({ success: false, error: 'Audio playback is unavailable.' });
  }

  stopAudioInContext();

  return new Promise((resolve) => {
    const audio = new Audio(normalized);
    activeAudio = audio;
    let settled = false;

    const finish = (result: { success: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (finishActiveAudio === finish) {
        finishActiveAudio = null;
      }
      if (activeAudio === audio) {
        audio.onended = null;
        audio.onerror = null;
        if (!result.success) {
          try {
            audio.pause();
          } catch {
            // Ignore pause errors during cleanup.
          }
          audio.src = '';
        }
        activeAudio = null;
      }
      resolve(result);
    };

    const timeoutId = setTimeout(() => {
      finish({ success: false, error: 'Audio playback timed out' });
    }, AUDIO_TIMEOUT_MS);

    finishActiveAudio = finish;

    audio.onended = () => finish({ success: true });
    audio.onerror = () => finish({ success: false, error: 'Could not play pronunciation audio.' });
    audio.play().catch(() => {
      finish({
        success: false,
        error: 'Playback failed.',
      });
    });
  });
}

export const wordService = {
  fetchWordExplanation,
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
