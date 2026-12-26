import * as z from 'zod/mini';
import { buildLookupCandidates, sanitizeWord } from '@gloss/core/dictionary';
import {
  normalizeDatamuse,
  normalizeFreeDictionary,
  normalizeWiktionary,
} from '@gloss/core/dictionarySources';
import type { APIErrorResponse, DictionaryResponse } from '@gloss/core/wordType';
import type { ApiConfig } from '../config.ts';
import type { ApiStore, LexicalData } from '../store.ts';

const FREE_DICT_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const WIKTIONARY_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const DATAMUSE_URL = 'https://api.datamuse.com/words';

const HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 10 * 60 * 1000;

const datamuseListSchema = z.array(z.object({ word: z.string() }));

function appendDatamuseKey(url: URL, key?: string) {
  if (key) url.searchParams.set('k', key);
}

export async function lookupWordCached(
  rawWord: string,
  store: ApiStore,
  config: ApiConfig,
  fetchFn: typeof fetch = fetch,
): Promise<{ word: string; source: string; cached: boolean; data: DictionaryResponse }> {
  const word = sanitizeWord(rawWord);
  if (!word || word.length > 60) {
    throw new Error('Provide a valid word or short phrase (max 60 characters).');
  }
  const wordKey = word.toLowerCase();
  const cached = await store.getDictionaryCache(wordKey);
  if (cached) {
    return { word, source: cached.source, cached: true, data: cached.entryJson };
  }

  const candidates = buildLookupCandidates(word);
  let lastError: APIErrorResponse | null = null;
  let hadConfirmedMiss = false;

  for (const candidate of candidates) {
    try {
      const res = await fetchFn(`${FREE_DICT_URL}${encodeURIComponent(candidate)}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.status === 404 || res.ok) {
        const normalized = normalizeFreeDictionary(candidate, await res.json());
        if (normalized.status === 'found') {
          await store.putDictionaryCache({
            wordKey,
            source: 'free-dictionary',
            entryJson: normalized.entries,
            lexicalJson: null,
            enrichmentJson: null,
            expiresAt: Date.now() + HIT_TTL_MS,
          });
          return { word, source: 'free-dictionary', cached: false, data: normalized.entries };
        }
        hadConfirmedMiss = true;
        lastError = normalized.error;
      }
    } catch {
      // Fall through to next candidate/source.
    }
  }

  for (const candidate of candidates.slice(0, 2)) {
    try {
      const res = await fetchFn(`${WIKTIONARY_URL}${encodeURIComponent(candidate)}`, {
        signal: AbortSignal.timeout(5000),
        headers: {
          Accept: 'application/json',
          // Wikimedia requires an identifying User-Agent (impossible from browser JS).
          'User-Agent': config.wiktionaryUserAgent,
        },
      });
      if (res.status === 404) {
        hadConfirmedMiss = true;
        continue;
      }
      if (res.ok) {
        const entries = normalizeWiktionary(candidate, await res.json());
        if (entries) {
          await store.putDictionaryCache({
            wordKey,
            source: 'wiktionary',
            entryJson: entries,
            lexicalJson: null,
            enrichmentJson: null,
            expiresAt: Date.now() + HIT_TTL_MS,
          });
          return { word, source: 'wiktionary', cached: false, data: entries };
        }
        hadConfirmedMiss = true;
      }
    } catch {
      // Fall through to Datamuse.
    }
  }

  let suggestions: string[] = [];
  for (const candidate of candidates.slice(0, 2)) {
    try {
      const dmUrl = new URL(DATAMUSE_URL);
      dmUrl.searchParams.set('sp', candidate);
      dmUrl.searchParams.set('md', 'd');
      dmUrl.searchParams.set('max', '5');
      appendDatamuseKey(dmUrl, config.datamuseApiKey);
      const res = await fetchFn(dmUrl, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const normalized = normalizeDatamuse(candidate, await res.json());
        if (normalized.entries) {
          await store.putDictionaryCache({
            wordKey,
            source: 'datamuse',
            entryJson: normalized.entries,
            lexicalJson: null,
            enrichmentJson: null,
            expiresAt: Date.now() + HIT_TTL_MS,
          });
          return { word, source: 'datamuse', cached: false, data: normalized.entries };
        }
        hadConfirmedMiss = true;
        if (!suggestions.length) suggestions = normalized.suggestions;
      }
    } catch {
      // Keep trying.
    }
  }

  if (!suggestions.length) {
    try {
      const slUrl = new URL(DATAMUSE_URL);
      slUrl.searchParams.set('sl', word);
      slUrl.searchParams.set('max', '5');
      appendDatamuseKey(slUrl, config.datamuseApiKey);
      const res = await fetchFn(slUrl, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const parsed = datamuseListSchema.safeParse(await res.json());
        if (parsed.success) {
          suggestions = parsed.data
            .map((d) => d.word.trim())
            .filter((s) => s && s.toLowerCase() !== wordKey)
            .slice(0, 5);
        }
      }
    } catch {
      // Non-fatal.
    }
  }

  const notFound: APIErrorResponse = {
    title: lastError?.title ?? 'No Definitions Found',
    message: lastError?.message ?? `We couldn't find a definition for "${word}".`,
    resolution: lastError?.resolution ?? 'Check the spelling or try one of the suggestions.',
    queriedWord: word,
    ...(suggestions.length ? { suggestions } : {}),
  };

  if (hadConfirmedMiss) {
    await store.putDictionaryCache({
      wordKey,
      source: 'not-found',
      entryJson: notFound,
      lexicalJson: null,
      enrichmentJson: null,
      expiresAt: Date.now() + NOT_FOUND_TTL_MS,
    });
  }
  return { word, source: 'not-found', cached: false, data: notFound };
}

async function queryDatamuseParam(
  param: 'rel_syn' | 'rel_ant' | 'rel_rhy' | 'ml',
  word: string,
  config: ApiConfig,
  fetchFn: typeof fetch,
): Promise<string[]> {
  const url = new URL(DATAMUSE_URL);
  url.searchParams.set(param, word);
  url.searchParams.set('max', '8');
  appendDatamuseKey(url, config.datamuseApiKey);
  const res = await fetchFn(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) return [];
  const parsed = datamuseListSchema.safeParse(await res.json());
  if (!parsed.success) return [];
  const lower = word.toLowerCase();
  return [...new Set(parsed.data.map((item) => item.word.trim()))]
    .filter((item) => item && item.toLowerCase() !== lower)
    .slice(0, 8);
}

export async function lookupLexicalRelations(
  rawWord: string,
  store: ApiStore,
  config: ApiConfig,
  fetchFn: typeof fetch = fetch,
): Promise<{ cached: boolean; lexical: LexicalData }> {
  const word = sanitizeWord(rawWord);
  if (!word || word.length > 60) {
    throw new Error('Provide a valid word or short phrase (max 60 characters).');
  }
  const wordKey = word.toLowerCase();
  const cached = await store.getDictionaryCache(wordKey);
  if (cached?.lexicalJson) {
    return { cached: true, lexical: cached.lexicalJson };
  }

  const [synonyms, antonyms, rhymes, relatedConcepts] = await Promise.all([
    queryDatamuseParam('rel_syn', word, config, fetchFn).catch(() => []),
    queryDatamuseParam('rel_ant', word, config, fetchFn).catch(() => []),
    queryDatamuseParam('rel_rhy', word, config, fetchFn).catch(() => []),
    queryDatamuseParam('ml', word, config, fetchFn).catch(() => []),
  ]);

  const lexical: LexicalData = { word, synonyms, antonyms, rhymes, relatedConcepts };
  if (cached) {
    await store.patchDictionaryLexical(wordKey, lexical);
  }
  return { cached: false, lexical };
}
