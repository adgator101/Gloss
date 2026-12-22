import { DEFAULT_SETTINGS } from '../types/wordType';
import type { DictionaryEntry, DictionaryResponse, ExtensionSettings } from '../types/wordType';

const API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_HISTORY_ITEMS = 10;
const MAX_WORD_LENGTH = 60;

export function sanitizeWord(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function isLookupCandidate(raw: string): boolean {
  const cleaned = sanitizeWord(raw);
  if (!cleaned || cleaned.length > MAX_WORD_LENGTH) return false;
  // Allow single words or short phrases (up to 4 words) containing letters/numbers/hyphens/apostrophes
  const words = cleaned.split(' ');
  return words.length <= 4 && /\p{L}/u.test(cleaned);
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getAudioUrl(entry: DictionaryEntry | undefined): string | null {
  if (!entry?.phonetics?.length) return null;
  const raw = entry.phonetics.find((p) => p.audio && p.audio.trim().length > 0)?.audio?.trim();
  if (!raw) return null;
  const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
  return isSafeHttpUrl(normalized) ? normalized : null;
}

export function getPhoneticText(entry: DictionaryEntry | undefined): string | null {
  if (!entry) return null;
  const text = entry.phonetic?.trim() || entry.phonetics?.find((p) => p.text?.trim())?.text?.trim();
  return text || null;
}

const fetchWordExplanation = async (rawWord: string): Promise<DictionaryResponse> => {
  const word = sanitizeWord(rawWord);
  if (!word) {
    throw new Error('Please select or type a valid word.');
  }
  if (word.length > MAX_WORD_LENGTH) {
    throw new Error('Selection is too long. Please select a single word or short phrase.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_URL}${encodeURIComponent(word)}`, {
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new Error('Too many requests. Please wait a moment and try again.');
    }

    if (!response.ok && response.status !== 404) {
      throw new Error(`Dictionary service returned an error (${response.status}).`);
    }

    const data: unknown = await response.json();

    if (Array.isArray(data)) {
      return data as DictionaryEntry[];
    }

    if (data && typeof data === 'object' && 'title' in data && 'message' in data) {
      return data as DictionaryResponse;
    }

    throw new Error('Received an unexpected response from the dictionary service.');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request timed out. Please check your internet connection.', {
        cause: error,
      });
    }
    if (error instanceof TypeError) {
      throw new Error('Network error. Please check your internet connection.', {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

const getSearchHistory = async (): Promise<string[]> => {
  const result = await chrome.storage.local.get('searchHistory');
  return Array.isArray(result.searchHistory)
    ? result.searchHistory.filter((item): item is string => typeof item === 'string')
    : [];
};

const saveSearchToHistory = async (rawWord: string): Promise<string[]> => {
  const wordClean = sanitizeWord(rawWord).toLowerCase();
  if (!wordClean) return getSearchHistory();

  const existing = await getSearchHistory();
  const updated = [wordClean, ...existing.filter((w) => w !== wordClean)].slice(
    0,
    MAX_HISTORY_ITEMS,
  );
  await chrome.storage.local.set({ searchHistory: updated });
  return updated;
};

const removeSearchFromHistory = async (word: string): Promise<string[]> => {
  const existing = await getSearchHistory();
  const updated = existing.filter((w) => w !== word);
  await chrome.storage.local.set({ searchHistory: updated });
  return updated;
};

const clearSearchHistory = async (): Promise<void> => {
  await chrome.storage.local.remove('searchHistory');
};

const getSettings = async (): Promise<ExtensionSettings> => {
  const result = await chrome.storage.local.get('settings');
  const raw = result.settings as Partial<ExtensionSettings> | undefined;
  return {
    subtitleModeEnabled:
      typeof raw?.subtitleModeEnabled === 'boolean'
        ? raw.subtitleModeEnabled
        : DEFAULT_SETTINGS.subtitleModeEnabled,
    autoPauseVideo:
      typeof raw?.autoPauseVideo === 'boolean'
        ? raw.autoPauseVideo
        : DEFAULT_SETTINGS.autoPauseVideo,
  };
};

const saveSettings = async (patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> => {
  const current = await getSettings();
  const next: ExtensionSettings = { ...current, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
};

export const wordService = {
  fetchWordExplanation,
  getSearchHistory,
  saveSearchToHistory,
  removeSearchFromHistory,
  clearSearchHistory,
  getSettings,
  saveSettings,
};
