import { DEFAULT_SETTINGS } from '../types/wordType';
import type {
  APIErrorResponse,
  DictionaryEntry,
  DictionaryResponse,
  DoubleClickMode,
  ExtensionSettings,
  SavedWord,
  ThemeMode,
} from '../types/wordType';

const API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_HISTORY_ITEMS = 12;
const MAX_SAVED_WORDS = 500;
const MAX_WORD_LENGTH = 60;

export function sanitizeWord(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/['’]s$/iu, '');
}

export function isLookupCandidate(raw: string): boolean {
  const cleaned = sanitizeWord(raw);
  if (!cleaned || cleaned.length > MAX_WORD_LENGTH) return false;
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

/**
 * Generate a small set of fallback lookup candidates for common English inflections
 * (e.g. "cats" -> "cat", "running" -> "run", "explained" -> "explain", "happily" -> "happy").
 */
function buildLookupCandidates(word: string): string[] {
  const lower = word.toLowerCase();
  const candidates: string[] = [word];

  if (word !== lower) candidates.push(lower);

  // Only attempt stemming for single words.
  if (!lower.includes(' ') && lower.length > 3) {
    if (lower.endsWith('ies') && lower.length > 4) {
      candidates.push(`${lower.slice(0, -3)}y`);
    } else if (lower.endsWith('es') && lower.length > 4) {
      candidates.push(lower.slice(0, -2));
      candidates.push(lower.slice(0, -1));
    } else if (lower.endsWith('s') && !lower.endsWith('ss')) {
      candidates.push(lower.slice(0, -1));
    }

    if (lower.endsWith('ing') && lower.length > 5) {
      const stem = lower.slice(0, -3);
      candidates.push(stem);
      candidates.push(`${stem}e`);
      if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    } else if (lower.endsWith('ed') && lower.length > 4) {
      const stem = lower.slice(0, -2);
      candidates.push(stem);
      candidates.push(`${stem}e`);
      if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    } else if (lower.endsWith('ly') && lower.length > 4) {
      candidates.push(lower.slice(0, -2));
    }
  }

  return Array.from(new Set(candidates)).slice(0, 4);
}

async function fetchSingleCandidate(word: string, signal: AbortSignal): Promise<DictionaryResponse> {
  const response = await fetch(`${API_URL}${encodeURIComponent(word)}`, { signal });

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
    return { ...(data as APIErrorResponse), queriedWord: word };
  }

  throw new Error('Received an unexpected response from the dictionary service.');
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
    const candidates = buildLookupCandidates(word);
    let lastNotFound: APIErrorResponse | null = null;

    for (const candidate of candidates) {
      const result = await fetchSingleCandidate(candidate, controller.signal);
      if (Array.isArray(result) && result.length > 0) {
        return result;
      }
      if (!Array.isArray(result)) {
        lastNotFound = result;
      }
    }

    return (
      lastNotFound ?? {
        title: 'No Definitions Found',
        message: `We couldn't find a definition for "${word}".`,
        resolution: 'Try checking the spelling or search Wiktionary / Google below.',
        queriedWord: word,
      }
    );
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

function canUseStorage(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id && chrome.storage?.local);
  } catch {
    return false;
  }
}

const getSearchHistory = async (): Promise<string[]> => {
  if (!canUseStorage()) return [];
  try {
    const result = await chrome.storage.local.get('searchHistory');
    return Array.isArray(result.searchHistory)
      ? result.searchHistory.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
};

const saveSearchToHistory = async (rawWord: string): Promise<string[]> => {
  const wordClean = sanitizeWord(rawWord).toLowerCase();
  if (!wordClean || !canUseStorage()) return getSearchHistory();

  const existing = await getSearchHistory();
  const updated = [wordClean, ...existing.filter((w) => w !== wordClean)].slice(
    0,
    MAX_HISTORY_ITEMS,
  );
  await chrome.storage.local.set({ searchHistory: updated });
  return updated;
};

const removeSearchFromHistory = async (word: string): Promise<string[]> => {
  if (!canUseStorage()) return [];
  const existing = await getSearchHistory();
  const updated = existing.filter((w) => w !== word);
  await chrome.storage.local.set({ searchHistory: updated });
  return updated;
};

const clearSearchHistory = async (): Promise<void> => {
  if (!canUseStorage()) return;
  await chrome.storage.local.remove('searchHistory');
};

export function normalizeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const doubleClickMode: DoubleClickMode =
    raw?.doubleClickMode === 'off' || raw?.doubleClickMode === 'alt' || raw?.doubleClickMode === 'always'
      ? raw.doubleClickMode
      : DEFAULT_SETTINGS.doubleClickMode;

  const theme: ThemeMode =
    raw?.theme === 'auto' || raw?.theme === 'light' || raw?.theme === 'dark'
      ? raw.theme
      : DEFAULT_SETTINGS.theme;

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
  };
}

const getSettings = async (): Promise<ExtensionSettings> => {
  if (!canUseStorage()) return DEFAULT_SETTINGS;
  try {
    const result = await chrome.storage.local.get('settings');
    return normalizeSettings(result.settings as Partial<ExtensionSettings> | undefined);
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const saveSettings = async (patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> => {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...patch });
  if (canUseStorage()) {
    await chrome.storage.local.set({ settings: next });
  }
  return next;
};

const getSavedWords = async (): Promise<SavedWord[]> => {
  if (!canUseStorage()) return [];
  try {
    const result = await chrome.storage.local.get('savedWords');
    if (!Array.isArray(result.savedWords)) return [];
    return result.savedWords.filter(
      (item): item is SavedWord =>
        Boolean(item) && typeof item === 'object' && typeof (item as SavedWord).word === 'string',
    );
  } catch {
    return [];
  }
};

export function entryToSavedWord(entry: DictionaryEntry): SavedWord {
  const primaryMeaning = entry.meanings?.[0];
  const primaryDef = primaryMeaning?.definitions?.[0];
  return {
    word: entry.word,
    phonetic: getPhoneticText(entry),
    partOfSpeech: primaryMeaning?.partOfSpeech ?? '',
    definition: primaryDef?.definition ?? '',
    example: primaryDef?.example,
    savedAt: Date.now(),
  };
}

const toggleSavedWord = async (
  entry: DictionaryEntry,
): Promise<{ saved: boolean; list: SavedWord[] }> => {
  if (!canUseStorage()) return { saved: false, list: [] };
  const existing = await getSavedWords();
  const key = entry.word.toLowerCase();
  const alreadySaved = existing.some((item) => item.word.toLowerCase() === key);

  const list = alreadySaved
    ? existing.filter((item) => item.word.toLowerCase() !== key)
    : [entryToSavedWord(entry), ...existing].slice(0, MAX_SAVED_WORDS);

  await chrome.storage.local.set({ savedWords: list });
  return { saved: !alreadySaved, list };
};

const removeSavedWord = async (word: string): Promise<SavedWord[]> => {
  if (!canUseStorage()) return [];
  const existing = await getSavedWords();
  const key = word.toLowerCase();
  const list = existing.filter((item) => item.word.toLowerCase() !== key);
  await chrome.storage.local.set({ savedWords: list });
  return list;
};

const clearSavedWords = async (): Promise<void> => {
  if (!canUseStorage()) return;
  await chrome.storage.local.remove('savedWords');
};

export function formatSavedWordsCsv(words: SavedWord[]): string {
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const header = ['Word', 'Phonetic', 'Part of Speech', 'Definition', 'Example'].join(',');
  const rows = words.map((item) =>
    [
      escape(item.word),
      escape(item.phonetic ?? ''),
      escape(item.partOfSpeech),
      escape(item.definition),
      escape(item.example ?? ''),
    ].join(','),
  );
  return [header, ...rows].join('\n');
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

export function playAudioInContext(url: string): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    let settled = false;
    const timeoutId = setTimeout(() => finish({ success: true }), 15_000);

    const finish = (result: { success: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      audio.onended = null;
      audio.onerror = null;
      resolve(result);
    };

    audio.onended = () => finish({ success: true });
    audio.onerror = () => finish({ success: false, error: 'Could not play pronunciation audio.' });
    audio.play().catch((err: unknown) => {
      finish({
        success: false,
        error: err instanceof Error ? err.message : 'Playback failed.',
      });
    });
  });
}

export const wordService = {
  fetchWordExplanation,
  getSearchHistory,
  saveSearchToHistory,
  removeSearchFromHistory,
  clearSearchHistory,
  getSettings,
  saveSettings,
  getSavedWords,
  toggleSavedWord,
  removeSavedWord,
  clearSavedWords,
};
