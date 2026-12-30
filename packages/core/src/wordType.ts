export type DictionarySource = 'free-dictionary' | 'wiktionary' | 'datamuse' | 'cache';
export type AccentPreference = 'us' | 'uk' | 'au' | 'any';
export type AccentTag = 'us' | 'uk' | 'au' | 'other';
export type FontSizeOption = 'sm' | 'md' | 'lg';
export type PopupTabId = 'lookup' | 'saved' | 'study' | 'settings';
export type ExportFormat = 'csv' | 'json' | 'anki-tsv';

export interface License {
  name: string;
  url: string;
}

export interface Phonetic {
  text?: string;
  audio?: string;
  sourceUrl?: string;
  license?: License;
  accent?: AccentTag;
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
  origin?: string;
  etymology?: string;
  source?: DictionarySource;
  fetchedAt?: number;
  suggestions?: string[];
}

export interface APIErrorResponse {
  title: string;
  message: string;
  resolution?: string;
  queriedWord?: string;
  suggestions?: string[];
}

export type DictionaryResponse = DictionaryEntry[] | APIErrorResponse;

export interface DictionaryCacheEntry {
  key: string;
  data: DictionaryResponse;
  source: DictionarySource;
  cachedAt: number;
  expiresAt: number;
  hitCount?: number;
}

export interface CacheStats {
  entries: number;
  approxBytes: number;
  hits: number;
  misses: number;
}

export interface FetchWordResponse {
  ok: boolean;
  data?: DictionaryResponse;
  error?: string;
  requestId?: number;
  source?: DictionarySource;
  cached?: boolean;
  review?: SavedReview;
  saved?: boolean;
  lookupUnconfirmed?: boolean;
  savedAt?: number;
  linkId?: string;
}

// The one saved word that was just looked up, when it is due for review.
export type SavedReview = Pick<
  SavedWord,
  'word' | 'savedAt' | 'definition' | 'partOfSpeech' | 'contextSentence'
>;

export interface ReviewWordResponse {
  days?: number;
  xp?: number;
  locked?: boolean;
  error?: string;
}

export interface PlayAudioResponse {
  success: boolean;
  error?: string;
  usedTtsFallback?: boolean;
}

export interface GenericActionResponse {
  ok: boolean;
  error?: string;
}

/* ─── Spaced Repetition (SM-2) & Study Types ─── */

export type SRSStatus = 'new' | 'learning' | 'review' | 'relearning' | 'mastered';
export type SRSRating = 'again' | 'hard' | 'good' | 'easy';

export interface SRSState {
  ease: number;
  interval: number;
  repetitions: number;
  dueAt: number;
  lastReviewedAt?: number;
  lapses: number;
  status: SRSStatus;
}

export interface SavedWord {
  word: string;
  phonetic: string | null;
  partOfSpeech: string;
  definition: string;
  example?: string;
  savedAt: number;
  contextSentence?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  notes?: string;
  tags?: string[];
  accent?: AccentTag;
  audioUrl?: string;
  srs?: SRSState;
  updatedAt?: number;
  deletedAt?: number;
}

export type StudyMode = 'flashcards' | 'quiz' | 'typing' | 'daily';

export interface StudySession {
  id: string;
  mode: StudyMode;
  startedAt: number;
  completedAt?: number;
  cardCount: number;
  reviewedCount: number;
  correctCount: number;
  wordKeys: string[];
}

export type QuizQuestionType = 'meaning' | 'word' | 'context';

export interface QuizQuestion {
  id: string;
  word: string;
  prompt: string;
  correctAnswer: string;
  options: string[];
  type: QuizQuestionType;
  partOfSpeech?: string;
  phonetic?: string | null;
  example?: string;
  sourceWord: SavedWord;
}

export interface LearningStats {
  totalLookups: number;
  totalReviews: number;
  correctReviews: number;
  streakDays: number;
  longestStreakDays: number;
  lastStudyDate?: string;
  lastLookupDate?: string;
  dailyGoal: number;
  goalUpdatedAt?: number;
  streakTarget?: {
    days: (typeof import('./progress.ts').streakTargets)[number];
    updatedAt: number;
  };
  /** Local calendar days with a review or lookup. No words or answers. */
  activity?: {
    day: string;
    reviews: number;
    correct?: number;
    xp?: number;
    /** Time spent answering, in milliseconds. */
    ms?: number;
    lookups?: number;
    /** The daily goal bonus was paid. */
    goal?: boolean;
  }[];
  /** Missing in libraries saved before XP was recorded separately. */
  xp?: number;
  /** Practice sounds are on unless the learner turned them off. */
  muted?: boolean;
  todayReviews: number;
  todayLookups: number;
  updatedAt?: number;
}

export const DEFAULT_LEARNING_STATS: LearningStats = {
  totalLookups: 0,
  totalReviews: 0,
  correctReviews: 0,
  streakDays: 0,
  longestStreakDays: 0,
  dailyGoal: 10,
  todayReviews: 0,
  todayLookups: 0,
};

/* ─── Lookup History ─── */

export interface LookupHistoryEntry {
  word: string;
  lookedUpAt: number;
  sourceUrl?: string;
  sourceTitle?: string;
  partOfSpeech?: string;
  phonetic?: string | null;
  count?: number;
}

export type HistoryEntry = string | LookupHistoryEntry;

/* ─── Google Auth ─── */

export type AuthProvider = 'google';
export type AuthStatus = 'signed_out' | 'signing_in' | 'signed_in' | 'error';

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  picture?: string;
  provider: AuthProvider;
}

export interface AuthConfig {
  clientId?: string;
  scopes: string[];
  redirectUri?: string;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  accessToken?: string;
  expiresAt?: number;
  configuredClientId?: string;
  error?: string;
  lastSignedInAt?: number;
}

export interface AuthResponse {
  ok: boolean;
  state: AuthState;
  error?: string;
}

export const DEFAULT_AUTH_STATE: AuthState = {
  status: 'signed_out',
  user: null,
};

/* ─── Cloud Sync (Google Drive appDataFolder) ─── */

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'error';
export type SyncConflictStrategy = 'lww' | 'merge';
export type SyncErrorCode =
  | 'locked'
  | 'unauthenticated'
  | 'network'
  | 'quota'
  | 'invalid_payload'
  | 'rate_limited'
  | 'not_configured'
  | 'unknown';

export interface SyncMetadata {
  historyClearedAt?: number;
  schemaVersion: number;
  deviceId: string;
  lastSyncedAt?: number;
  lastModifiedAt: number;
  driveFileId?: string;
  revision?: number;
  strategy: SyncConflictStrategy;
}

export interface SyncPayload {
  displayName?: string;
  meta: SyncMetadata;
  savedWords: SavedWord[];
  history?: LookupHistoryEntry[];
  practice?: import('./practiceLog.ts').PracticeSession[];
  settings?: ExtensionSettings;
  stats?: LearningStats;
}

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt?: number;
  lastError?: string;
  errorCode?: SyncErrorCode;
  driveFileId?: string;
  pendingChanges: number;
  deviceId?: string;
}

export interface SyncResult {
  ok: boolean;
  status: SyncStatus;
  uploaded?: number;
  downloaded?: number;
  merged?: number;
  deleted?: number;
  conflictsResolved?: number;
  syncedAt?: number;
  error?: string;
  errorCode?: SyncErrorCode;
}

export interface SyncResponse {
  ok: boolean;
  state: SyncState;
  result?: SyncResult;
  error?: string;
}

export interface CacheStatsResponse {
  ok: boolean;
  stats?: CacheStats;
  error?: string;
}

export const DEFAULT_SYNC_STATE: SyncState = {
  status: 'idle',
  pendingChanges: 0,
};

/* ─── Settings ─── */

export type ThemeMode = 'auto' | 'light' | 'dark';
export type DoubleClickMode = 'off' | 'alt' | 'always';

export interface ExtensionSettings {
  showSelectionButton: boolean;
  doubleClickMode: DoubleClickMode;
  subtitleModeEnabled: boolean;
  autoPauseVideo: boolean;
  theme: ThemeMode;
  autoSync?: boolean;
  preferredAccent?: AccentPreference;
  ttsFallback?: boolean;
  fontSize?: FontSizeOption;
  saveContextSentence?: boolean;
  // Ask for the meaning first when a word that is due turns up on a page.
  reviewOnLookup?: boolean;
  showSynonymsCount?: number;
  compactMode?: boolean;
  dailyReviewGoal?: number;
  googleClientId?: string;
  updatedAt?: number;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  showSelectionButton: true,
  doubleClickMode: 'alt',
  subtitleModeEnabled: true,
  autoPauseVideo: true,
  theme: 'auto',
  autoSync: false,
  preferredAccent: 'any',
  ttsFallback: true,
  fontSize: 'md',
  saveContextSentence: true,
  reviewOnLookup: true,
  showSynonymsCount: 5,
  compactMode: false,
  dailyReviewGoal: 10,
};

/* ─── Runtime Messages ─── */

export type ExtensionMessage =
  | { action: 'trigger_explanation'; triggerId: string }
  | { action: 'account_changed' }
  | { action: 'explain_selection'; text?: string }
  | { action: 'claim_trigger'; triggerId: string }
  | { action: 'capture_context'; text: string }
  | { action: 'save_notice'; word: string; ok: boolean; locked?: boolean }
  | {
      action: 'fetch_word';
      text: string;
      requestId?: number;
      bypassCache?: boolean;
      preferredAccent?: AccentPreference;
      contextSentence?: string;
      sourceUrl?: string;
      sourceTitle?: string;
    }
  | {
      action: 'review_word';
      linkId?: string;
      word: string;
      savedAt: number;
      rating: SRSRating;
      id: string;
      ms: number;
    }
  | { action: 'play_audio'; url: string }
  | { action: 'play_audio_offscreen'; url: string }
  | {
      action: 'speak_tts';
      text: string;
      lang?: string;
      accent?: AccentPreference;
      rate?: number;
    }
  | { action: 'stop_audio' }
  | { action: 'open_shortcuts' }
  | { action: 'open_popup_tab'; tab?: PopupTabId }
  | { action: 'subtitle_state_changed'; enabled: boolean }
  | { action: 'settings_updated'; settings: ExtensionSettings }
  | { action: 'auth_get_state' }
  | { action: 'auth_sign_in'; interactive?: boolean; clientId?: string }
  | { action: 'auth_sign_out' }
  | { action: 'sync_inspect' }
  | { action: 'sync_get_state' }
  | { action: 'sync_now'; force?: boolean }
  | { action: 'sync_push' }
  | { action: 'sync_pull' }
  | { action: 'cache_clear' }
  | { action: 'cache_stats' }
  | { action: 'export_words'; format: ExportFormat }
  | { action: 'get_stats' };
