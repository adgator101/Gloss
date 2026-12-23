export interface License {
  name: string;
  url: string;
}

export interface Phonetic {
  text?: string;
  audio?: string;
  sourceUrl?: string;
  license?: License;
}

export interface Definition {
  definition: string;
  synonyms: string[];
  antonyms: string[];
  example?: string;
}

export interface Meaning {
  partOfSpeech: string;
  definitions: Definition[];
  synonyms: string[];
  antonyms: string[];
}

export interface DictionaryEntry {
  word: string;
  phonetic?: string;
  phonetics: Phonetic[];
  meanings: Meaning[];
  license?: License;
  sourceUrls?: string[];
}

export interface APIErrorResponse {
  title: string;
  message: string;
  resolution?: string;
  queriedWord?: string;
}

export type DictionaryResponse = DictionaryEntry[] | APIErrorResponse;

export interface FetchWordResponse {
  ok: boolean;
  data?: DictionaryResponse;
  error?: string;
  requestId?: number;
}

export interface PlayAudioResponse {
  success: boolean;
  error?: string;
}

export interface SavedWord {
  word: string;
  phonetic: string | null;
  partOfSpeech: string;
  definition: string;
  example?: string;
  savedAt: number;
}

export type ThemeMode = 'auto' | 'light' | 'dark';
export type DoubleClickMode = 'off' | 'alt' | 'always';

export interface ExtensionSettings {
  showSelectionButton: boolean;
  doubleClickMode: DoubleClickMode;
  subtitleModeEnabled: boolean;
  autoPauseVideo: boolean;
  theme: ThemeMode;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  showSelectionButton: true,
  doubleClickMode: 'alt',
  subtitleModeEnabled: true,
  autoPauseVideo: true,
  theme: 'auto',
};

export type ExtensionMessage =
  | { action: 'trigger_explanation'; text?: string; triggerId?: number }
  | { action: 'claim_trigger'; triggerId: number }
  | { action: 'show_empty_hint' }
  | { action: 'fetch_word'; text: string; requestId?: number }
  | { action: 'play_audio'; url: string }
  | { action: 'play_audio_offscreen'; url: string }
  | { action: 'open_shortcuts' };
