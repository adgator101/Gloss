import { UserError } from '@gloss/core/errors';
import {
  baseForm,
  buildLookupCandidates,
  MAX_WORD_LENGTH,
  preferAccent,
  sanitizeWord,
} from '@gloss/core/dictionary';
import { getCachedLookup, setCachedLookup } from './dictionaryCache.ts';
import type {
  AccentPreference,
  APIErrorResponse,
  DictionaryEntry,
  DictionaryResponse,
  DictionarySource,
} from '../types/wordType.ts';
import {
  MAX_SUGGESTIONS,
  normalizeDatamuse,
  normalizeFreeDictionary,
  normalizeWiktionary,
} from '@gloss/core/dictionarySources';

const FREE_DICTIONARY_API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const WIKTIONARY_API_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const DATAMUSE_API_URL = 'https://api.datamuse.com/words';

const FREE_DICT_TIMEOUT_MS = 6_000;
const WIKTIONARY_TIMEOUT_MS = 5_000;
const DATAMUSE_TIMEOUT_MS = 4_000;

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

async function withLookupTimeout<T>(
  provider: string,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(externalSignal?.reason);
  externalSignal?.throwIfAborted();
  externalSignal?.addEventListener('abort', cancel, { once: true });
  const timeout = new DOMException('Request timed out', 'AbortError');
  const timer = setTimeout(() => controller.abort(timeout), timeoutMs);
  try {
    return await request(controller.signal);
  } catch (error) {
    if (controller.signal.reason === timeout)
      throw new Error(`${provider} request timed out.`, { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', cancel);
  }
}

async function fetchFreeDictionaryCandidate(
  word: string,
  externalSignal?: AbortSignal,
): Promise<
  { status: 'found'; entries: DictionaryEntry[] } | { status: 'not_found'; error: APIErrorResponse }
> {
  return withLookupTimeout(
    'Free Dictionary',
    FREE_DICT_TIMEOUT_MS,
    externalSignal,
    async (signal) => {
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
    },
  );
}

async function fetchWiktionaryCandidate(
  word: string,
  externalSignal?: AbortSignal,
): Promise<DictionaryEntry[] | null> {
  return withLookupTimeout('Wiktionary', WIKTIONARY_TIMEOUT_MS, externalSignal, async (signal) => {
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
  });
}

async function fetchDatamuse(
  word: string,
  externalSignal?: AbortSignal,
): Promise<{ entries: DictionaryEntry[] | null; suggestions: string[] }> {
  return withLookupTimeout('Datamuse', DATAMUSE_TIMEOUT_MS, externalSignal, async (signal) => {
    const url = `${DATAMUSE_API_URL}?sp=${encodeURIComponent(word)}&md=d&max=${MAX_SUGGESTIONS}`;
    const response = await fetch(url, { signal });

    if (!response.ok) {
      throw new Error(`Datamuse returned an error (${response.status}).`);
    }

    return normalizeDatamuse(word, await response.json());
  });
}

async function fetchDatamuseSuggestions(
  word: string,
  externalSignal?: AbortSignal,
): Promise<string[]> {
  try {
    return await withLookupTimeout(
      'Datamuse',
      DATAMUSE_TIMEOUT_MS,
      externalSignal,
      async (signal) => {
        const url = `${DATAMUSE_API_URL}?sl=${encodeURIComponent(word)}&max=${MAX_SUGGESTIONS}`;
        const response = await fetch(url, { signal });
        if (!response.ok) return [];
        return normalizeDatamuse(word, await response.json()).suggestions;
      },
    );
  } catch (error) {
    if (externalSignal?.aborted) throw error;
    return [];
  }
}

const lookupWord = async (
  rawWord: string,
  signal?: AbortSignal,
  options?: FetchWordOptions,
): Promise<FetchWordDetailedResult> => {
  signal?.throwIfAborted();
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
    signal?.throwIfAborted();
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

  for (const candidate of candidates) {
    signal?.throwIfAborted();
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

  const fallbackCandidates = candidates.slice(0, 2);
  for (const candidate of fallbackCandidates) {
    signal?.throwIfAborted();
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

  let suggestions: string[] = [];
  for (const candidate of fallbackCandidates) {
    signal?.throwIfAborted();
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

  if (!hadConfirmedNotFound && lastTransientError) {
    if (lastTransientError instanceof TypeError) {
      throw new UserError('Network error. Please check your internet connection.', 'offline');
    }
    throw lastTransientError;
  }

  if (suggestions.length === 0 && !signal?.aborted) {
    suggestions = await fetchDatamuseSuggestions(word, signal);
  }

  signal?.throwIfAborted();
  const notFound: APIErrorResponse = {
    title: lastNotFound?.title ?? 'No Definitions Found',
    message: lastNotFound?.message ?? `We couldn't find a definition for "${word}".`,
    resolution:
      lastNotFound?.resolution ?? 'Try checking the spelling or search Wiktionary / Google below.',
    queriedWord: word,
    ...(suggestions.length > 0 ? { suggestions } : {}),
  };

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

export const fetchWord = async (
  rawWord: string,
  signal?: AbortSignal,
  options?: FetchWordOptions,
): Promise<DictionaryResponse> => {
  const result = await fetchWordDetailed(rawWord, signal, options);
  return result.data;
};
