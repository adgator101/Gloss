import { accounts } from '../../../../packages/account/src/account.ts';
import { canUseStorage, withStorageLock } from './extensionRuntime.ts';
import type {
  CacheStats,
  DictionaryCacheEntry,
  DictionaryResponse,
  DictionarySource,
} from '../types/wordType.ts';

const DICT_CACHE_KEY = 'glossDictCache';
const MAX_CACHE_ENTRIES = 150;
const CACHE_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_NOT_FOUND_TTL_MS = 10 * 60 * 1000;

interface StoredDictCache {
  entries: Record<string, DictionaryCacheEntry>;
  hits: number;
  misses: number;
}

function emptyCache(): StoredDictCache {
  return { entries: Object.create(null), hits: 0, misses: 0 };
}

// Account lookups must not persist outside the encrypted library.
let volatileCache = emptyCache();

async function readDictCache(): Promise<StoredDictCache> {
  if (accounts) return volatileCache;
  if (!canUseStorage()) return emptyCache();
  try {
    const result = await chrome.storage.local.get(DICT_CACHE_KEY);
    const raw = result[DICT_CACHE_KEY] as Partial<StoredDictCache> | undefined;
    if (!raw || typeof raw !== 'object') {
      return emptyCache();
    }
    const entries: Record<string, DictionaryCacheEntry> = Object.create(null);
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
    return emptyCache();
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
  const fresh: Record<string, DictionaryCacheEntry> = Object.create(null);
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

export async function getCachedLookup(wordKey: string): Promise<DictionaryCacheEntry | null> {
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

export async function setCachedLookup(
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
      volatileCache = emptyCache();
      return;
    }
    await chrome.storage.local.remove(DICT_CACHE_KEY);
  });
}
