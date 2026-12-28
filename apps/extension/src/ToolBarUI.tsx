import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BarChart3,
  Bookmark,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Download,
  Flame,
  GraduationCap,
  History,
  Keyboard,
  Loader2,
  Moon,
  MousePointerClick,
  PauseCircle,
  Pencil,
  Search,
  Settings,
  Subtitles,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { decryptPractice, learningProgress } from '@gloss/core';
import { GlossLogo } from './components/GlossLogo';
import { SavedWordEditor } from './components/SavedWordEditor';
import { StatsPanel } from './components/StatsPanel';
import { StudioLauncher } from './components/StudioLauncher';
import { StudyPanel } from './components/StudyPanel';
import { accounts, readAccount } from '../../../packages/account/src/account.ts';
import { SyncAuthCard } from './components/SyncAuthCard';
import type { ThemeTokens } from './styles/theme';
import { WordDefinitionCard } from './components/WordDefinitionCard';
import { BackupDialog, type BackupAction } from '@gloss/backup-ui';
import { downloadFile, readImportFile } from '@gloss/backup-ui/files';
import { exportSavedWords } from './services/exportService';
import { getWordSRS, isDueForReview } from './services/srsService';
import { isTtsAvailable, speakText, stopSpeaking } from './services/ttsService';
import { normalizeSettings, playAudioInContext, wordService } from './services/wordService';
import { getPopupTokens } from './styles/theme';
import {
  DEFAULT_AUTH_STATE,
  DEFAULT_LEARNING_STATS,
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_STATE,
} from './types/wordType';
import type {
  AccentPreference,
  AuthResponse,
  AuthState,
  CacheStats,
  CacheStatsResponse,
  DictionaryEntry,
  DictionaryResponse,
  DoubleClickMode,
  ExportFormat,
  ExtensionMessage,
  ExtensionSettings,
  FontSizeOption,
  LearningStats,
  PlayAudioResponse,
  SavedWord,
  SRSRating,
  SyncResponse,
  SyncState,
  ThemeMode,
} from './types/wordType';
import './index.css';

type TabId = 'lookup' | 'wordbook' | 'study' | 'stats' | 'settings';
type WordbookFilter = 'all' | 'due' | 'mastered' | `tag:${string}`;

interface HistorySnapshot {
  word: string;
  data: DictionaryResponse | null;
  error: string | null;
  isCached?: boolean;
  sourceLabel?: string;
}

function hasChromeRuntime(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function hasChromeStorage(): boolean {
  try {
    return hasChromeRuntime() && Boolean(chrome.storage?.local);
  } catch {
    return false;
  }
}

function sendRuntimeMessage<T>(message: ExtensionMessage): Promise<T | null> {
  if (!hasChromeRuntime()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: T | undefined) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

function getSyncBadgeStyle(
  status: SyncState['status'],
  tokens: ThemeTokens,
): { label: string; bg: string; color: string; border: string } {
  switch (status) {
    case 'syncing':
      return {
        label: 'Syncing',
        bg: tokens.infoBg,
        color: tokens.info,
        border: tokens.infoBorder,
      };
    case 'synced':
      return {
        label: 'Synced',
        bg: tokens.successBg,
        color: tokens.success,
        border: tokens.successBorder,
      };
    case 'offline':
      return {
        label: 'Offline',
        bg: tokens.warningBg,
        color: tokens.warning,
        border: tokens.warningBorder,
      };
    case 'conflict':
    case 'error':
      return {
        label: status === 'conflict' ? 'Conflict' : 'Error',
        bg: tokens.dangerBg,
        color: tokens.danger,
        border: tokens.dangerBorder,
      };
    case 'idle':
    default:
      return {
        label: 'Idle',
        bg: tokens.surfaceAlt,
        color: tokens.textMuted,
        border: tokens.border,
      };
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function mapSourceLabel(source?: string): string | undefined {
  if (source === 'wiktionary') return 'Wiktionary';
  if (source === 'datamuse') return 'Datamuse';
  if (source === 'free-dictionary') return 'Dictionary';
  return undefined;
}

const ToggleSwitch = ({
  checked,
  disabled,
  onChange,
  label,
  accent,
  offBg,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
  accent: string;
  offBg: string;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onChange}
    style={{
      position: 'relative',
      width: 36,
      height: 20,
      borderRadius: 9999,
      border: 'none',
      padding: 2,
      background: checked && !disabled ? accent : offBg,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.45 : 1,
      transition: 'background 0.16s ease',
      flexShrink: 0,
    }}
  >
    <span
      style={{
        display: 'block',
        width: 16,
        height: 16,
        borderRadius: '50%',
        background: '#ffffff',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.28)',
        transform: checked ? 'translateX(16px)' : 'translateX(0)',
        transition: 'transform 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    />
  </button>
);

const ConfirmButton = ({
  label,
  confirmLabel = 'Confirm',
  disabled,
  danger,
  tokens,
  onConfirm,
}: {
  label: string;
  confirmLabel?: string;
  disabled?: boolean;
  danger?: boolean;
  tokens: ThemeTokens;
  onConfirm: () => void;
}) => {
  const [armed, setArmed] = useState(false);

  if (armed && !disabled) {
    return (
      <div style={{ display: 'inline-flex', gap: 4 }}>
        <button
          type="button"
          onClick={() => setArmed(false)}
          style={{
            flex: 1,
            border: `1px solid ${tokens.border}`,
            background: tokens.surfaceAlt,
            color: tokens.textSecondary,
            borderRadius: 9,
            padding: '7px 8px',
            fontSize: 11.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            setArmed(false);
            onConfirm();
          }}
          style={{
            flex: 1,
            border: `1px solid ${tokens.dangerBorder}`,
            background: tokens.danger,
            color: '#ffffff',
            borderRadius: 9,
            padding: '7px 9px',
            fontSize: 11.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {confirmLabel}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setArmed(true)}
      disabled={disabled}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        padding: '8px 10px',
        borderRadius: 10,
        border: `1px solid ${danger ? tokens.dangerBorder : tokens.border}`,
        background: danger ? tokens.dangerBg : tokens.surface,
        color: disabled ? tokens.textSubtle : danger ? tokens.danger : tokens.textSecondary,
        fontSize: 12,
        fontWeight: 600,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.52 : 1,
      }}
    >
      <Trash2 size={12} />
      <span>{label}</span>
    </button>
  );
};

const ToolBarUI = () => {
  const [activeTab, setActiveTab] = useState<TabId>('lookup');
  const [searchInput, setSearchInput] = useState('');
  const [savedFilter, setSavedFilter] = useState('');
  const [wordbookFilter, setWordbookFilter] = useState<WordbookFilter>('all');
  const [editingWord, setEditingWord] = useState<SavedWord | null>(null);
  const [backup, setBackup] = useState<BackupAction | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [confirmHistoryClear, setConfirmHistoryClear] = useState(false);

  const [history, setHistory] = useState<string[]>([]);
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const [draftGoal, setDraftGoal] = useState<string>();
  const [stats, setStats] = useState<LearningStats>(DEFAULT_LEARNING_STATS);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [authState, setAuthState] = useState<AuthState>(DEFAULT_AUTH_STATE);
  const [syncState, setSyncState] = useState<SyncState>(DEFAULT_SYNC_STATE);
  const [authBusy, setAuthBusy] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [queriedWord, setQueriedWord] = useState('');
  const [isCurrentCached, setIsCurrentCached] = useState(false);
  const [currentSourceLabel, setCurrentSourceLabel] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl+Shift+E');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [navStack, setNavStack] = useState<HistorySnapshot[]>([]);
  const [prefersDark, setPrefersDark] = useState(() =>
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  // Refs for React 19 StrictMode-safe side effects & race guards
  const currentSnapshotRef = useRef<HistorySnapshot | null>(null);
  const navStackRef = useRef<HistorySnapshot[]>([]);
  const settingsRef = useRef<ExtensionSettings>(DEFAULT_SETTINGS);
  const searchRequestIdRef = useRef(0);
  const audioRequestIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    navStackRef.current = navStack;
  }, [navStack]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  const refreshCacheAndStats = useCallback(async () => {
    const [statsRes, cacheRes] = await Promise.all([
      sendRuntimeMessage<{ ok: boolean; stats?: LearningStats }>({ action: 'get_stats' }),
      sendRuntimeMessage<CacheStatsResponse>({ action: 'cache_stats' }),
    ]);

    if (statsRes?.ok && statsRes.stats) {
      setStats(statsRes.stats);
    } else {
      wordService
        .getLearningStats()
        .then(setStats)
        .catch(() => {});
    }

    if (cacheRes?.ok && cacheRes.stats) {
      setCacheStats(cacheRes.stats);
    } else {
      wordService
        .getCacheStats()
        .then(setCacheStats)
        .catch(() => {});
    }
  }, []);

  const refreshAuthAndSync = useCallback(async () => {
    if (accounts) return;
    const [authRes, syncRes] = await Promise.all([
      sendRuntimeMessage<AuthResponse>({ action: 'auth_get_state' }),
      sendRuntimeMessage<SyncResponse>({ action: 'sync_get_state' }),
    ]);
    if (authRes?.state) setAuthState(authRes.state);
    if (syncRes?.state) setSyncState(syncRes.state);
  }, []);

  // Initial load + chrome.storage.onChanged live subscription
  useEffect(() => {
    wordService
      .getSearchHistory()
      .then(setHistory)
      .catch(() => setHistory([]));
    wordService
      .getSavedWords()
      .then(setSavedWords)
      .catch(() => setSavedWords([]));
    wordService
      .getSettings()
      .then((loaded) => {
        settingsRef.current = loaded;
        setSettings(loaded);
      })
      .catch(() => setSettings(DEFAULT_SETTINGS));

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      void refreshCacheAndStats();
      void refreshAuthAndSync();
    });

    if (hasChromeStorage()) {
      if (!accounts)
        chrome.storage.local.get(['currentSelectionExplanation', 'requestedPopupTab'], (result) => {
          if (chrome.runtime.lastError) return;
          if (result.currentSelectionExplanation) {
            const data = result.currentSelectionExplanation as DictionaryResponse;
            setWordData(data);
            const word = Array.isArray(data) ? (data[0]?.word ?? '') : (data.queriedWord ?? '');
            const sourceLabel = Array.isArray(data) ? mapSourceLabel(data[0]?.source) : undefined;
            setQueriedWord(word);
            setCurrentSourceLabel(sourceLabel);
            currentSnapshotRef.current = {
              word,
              data,
              error: null,
              sourceLabel,
            };
          }
          const reqTab = result.requestedPopupTab as string | undefined;
          if (reqTab) {
            if (reqTab === 'saved') setActiveTab('wordbook');
            else if (
              reqTab === 'lookup' ||
              reqTab === 'wordbook' ||
              reqTab === 'study' ||
              reqTab === 'stats' ||
              reqTab === 'settings'
            ) {
              setActiveTab(reqTab);
            }
            void chrome.storage.local.remove('requestedPopupTab');
          }
        });

      chrome.commands?.getAll?.((commands) => {
        if (chrome.runtime.lastError) return;
        const triggerCmd = commands.find((c) => c.name === 'trigger_popup');
        if (triggerCmd?.shortcut) setShortcutLabel(triggerCmd.shortcut);
      });

      const handleStorageChange = (
        changes: Record<string, chrome.storage.StorageChange>,
        area: string,
      ) => {
        if (accounts) return;
        if (area === 'session' && changes.glossAuthState) {
          setAuthState(
            (changes.glossAuthState.newValue as AuthState | undefined) ?? DEFAULT_AUTH_STATE,
          );
        }
        if (area !== 'local') return;
        if (changes.savedWords) {
          void wordService
            .getSavedWords()
            .then(setSavedWords)
            .catch(() => {});
        }
        if (changes.searchHistory) {
          const val = changes.searchHistory.newValue;
          setHistory(
            Array.isArray(val) ? val.filter((w): w is string => typeof w === 'string') : [],
          );
        }
        if (changes.settings) {
          const next = normalizeSettings(
            changes.settings.newValue as Partial<ExtensionSettings> | undefined,
          );
          settingsRef.current = next;
          setSettings(next);
        }
        if (changes.glossLearningStats || changes.learningStats) {
          void wordService
            .getLearningStats()
            .then(setStats)
            .catch(() => {});
        }
        if (changes.glossSyncState && changes.glossSyncState.newValue) {
          setSyncState(changes.glossSyncState.newValue as SyncState);
        }
        if (changes.glossDictCache) {
          void wordService
            .getCacheStats()
            .then(setCacheStats)
            .catch(() => {});
        }
      };

      chrome.storage.onChanged.addListener(handleStorageChange);
      return () => {
        cancelled = true;
        chrome.storage.onChanged.removeListener(handleStorageChange);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [refreshAuthAndSync, refreshCacheAndStats]);

  const resolvedMode =
    settings.theme === 'auto' ? (prefersDark ? 'dark' : 'light') : settings.theme;
  const tokens = getPopupTokens(resolvedMode);

  // Side effects strictly OUTSIDE setState updater (React 19 StrictMode safe)
  const updateSettings = useCallback(
    (patch: Partial<ExtensionSettings>) => {
      const next = normalizeSettings({ ...settingsRef.current, ...patch, updatedAt: Date.now() });
      settingsRef.current = next;
      setSettings(next);
      wordService
        .saveSettings(accounts ? patch : next)
        .then((saved) => {
          settingsRef.current = saved;
          setSettings(saved);
          void sendRuntimeMessage({ action: 'settings_updated', settings: saved });
        })
        .catch((err: unknown) => {
          if (accounts) location.reload();
          showToast('error', err instanceof Error ? err.message : 'Failed to save setting.');
        });
    },
    [showToast],
  );

  const cycleQuickTheme = useCallback(() => {
    const nextTheme: ThemeMode = resolvedMode === 'dark' ? 'light' : 'dark';
    updateSettings({ theme: nextTheme });
  }, [resolvedMode, updateSettings]);

  const handleSearch = useCallback(
    async (wordToSearch: string, options?: { pushHistory?: boolean; bypassCache?: boolean }) => {
      const word = wordToSearch.trim();
      if (!word) return;

      const reqId = ++searchRequestIdRef.current;

      if (options?.pushHistory && currentSnapshotRef.current) {
        const nextStack = [...navStackRef.current.slice(-8), currentSnapshotRef.current];
        navStackRef.current = nextStack;
        setNavStack(nextStack);
      } else if (!options?.pushHistory && !options?.bypassCache) {
        navStackRef.current = [];
        setNavStack([]);
      }

      setActiveTab('lookup');
      setIsLoading(true);
      setErrorMessage(null);
      setAudioError(null);
      setSaveError(null);
      setPlayingAudioUrl(null);
      setSearchInput(word);
      setQueriedWord(word);
      setIsCurrentCached(false);
      setCurrentSourceLabel(undefined);

      try {
        let data: DictionaryResponse;
        let cached = false;
        let sourceLabel: string | undefined;

        const lookupOptions = {
          preferredAccent: settingsRef.current.preferredAccent,
          bypassCache: options?.bypassCache,
        };
        let handledByBackground = false;
        if (hasChromeRuntime()) {
          const resp = await sendRuntimeMessage<{
            ok: boolean;
            data?: DictionaryResponse;
            error?: string;
            source?: string;
            cached?: boolean;
          }>({
            action: 'fetch_word',
            text: word,
            requestId: reqId,
            ...lookupOptions,
          });

          if (reqId !== searchRequestIdRef.current) return;

          if (resp?.ok && resp.data) {
            handledByBackground = true;
            data = resp.data;
            cached = Boolean(resp.cached || resp.source === 'cache');
            sourceLabel =
              mapSourceLabel(resp.source) ??
              (Array.isArray(resp.data) ? mapSourceLabel(resp.data[0]?.source) : undefined);
          } else if (resp && !resp.ok && resp.error) {
            throw new Error(resp.error);
          } else {
            data = await wordService.fetchWordExplanation(word, undefined, lookupOptions);
            sourceLabel = Array.isArray(data) ? mapSourceLabel(data[0]?.source) : undefined;
          }
        } else {
          data = await wordService.fetchWordExplanation(word, undefined, lookupOptions);
          sourceLabel = Array.isArray(data) ? mapSourceLabel(data[0]?.source) : undefined;
        }

        if (reqId !== searchRequestIdRef.current) return;

        setWordData(data);
        setIsCurrentCached(cached);
        setCurrentSourceLabel(sourceLabel);
        currentSnapshotRef.current = { word, data, error: null, isCached: cached, sourceLabel };

        if (Array.isArray(data) && data.length > 0) {
          // The normal path updates the popup via storage.onChanged.
          if (accounts || !handledByBackground) {
            const history = handledByBackground
              ? await wordService.getSearchHistory()
              : await wordService.saveSearchToHistory(data[0].word || word);
            if (reqId === searchRequestIdRef.current) setHistory(history);
          }
          void refreshCacheAndStats();
        }
      } catch (error) {
        if (reqId !== searchRequestIdRef.current) return;
        const msg =
          error instanceof Error ? error.message : 'Unable to look up this word right now.';
        setWordData(null);
        setErrorMessage(msg);
        currentSnapshotRef.current = { word, data: null, error: msg };
      } finally {
        if (reqId === searchRequestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [refreshCacheAndStats],
  );

  // Side effects strictly OUTSIDE setNavStack updater (React 19 StrictMode safe)
  const handleGoBack = useCallback(() => {
    const stack = navStackRef.current;
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    const nextStack = stack.slice(0, -1);
    navStackRef.current = nextStack;
    setNavStack(nextStack);
    searchRequestIdRef.current += 1;
    setQueriedWord(previous.word);
    setSearchInput(previous.word);
    setWordData(previous.data);
    setErrorMessage(previous.error);
    setIsCurrentCached(Boolean(previous.isCached));
    setCurrentSourceLabel(previous.sourceLabel);
    currentSnapshotRef.current = previous;
    setIsLoading(false);
  }, []);

  const handleToggleSave = useCallback(
    (entry: DictionaryEntry) => {
      setSaveError(null);
      wordService
        .toggleSavedWord(entry, { preferredAccent: settingsRef.current.preferredAccent })
        .then(({ list }) => {
          setSavedWords(list);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Could not update your wordbook.';
          setSaveError(msg);
          showToast('error', msg);
        });
    },
    [showToast],
  );

  const handleUpdateSavedWord = useCallback(
    async (wordKey: string, patch: Partial<SavedWord>) => {
      const updated = await wordService.updateSavedWord(wordKey, patch);
      if (!updated) {
        throw new Error(`Could not find "${wordKey}" in your wordbook.`);
      }
      setSavedWords((prev) =>
        prev.map((item) =>
          item.word.trim().toLowerCase() === wordKey.trim().toLowerCase() ? updated : item,
        ),
      );
      showToast('success', `Updated "${updated.word}".`);
    },
    [showToast],
  );

  const handleRemoveSaved = useCallback(
    async (word: string) => {
      try {
        const list = await wordService.removeSavedWord(word);
        setSavedWords(list);
        if (editingWord && editingWord.word.toLowerCase() === word.toLowerCase()) {
          setEditingWord(null);
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Could not remove word.');
      }
    },
    [editingWord, showToast],
  );

  const handleRateWord = useCallback(async (word: string, rating: SRSRating, xp?: number) => {
    const result = await wordService.recordWordReview(word, rating, xp);
    setSavedWords(result.list);
    setStats(result.stats);
    if (!result.word)
      throw new Error('This word is no longer in your wordbook. Start a new round.');
  }, []);

  const handleExportFormat = useCallback(
    (format: ExportFormat | 'encrypted') => {
      setShowExportMenu(false);
      if (savedWords.length === 0) return;
      if (format === 'encrypted') {
        setBackup('export');
        return;
      }
      const { content, mimeType, extension } = exportSavedWords(
        savedWords,
        format,
        format === 'json' ? settings : undefined,
      );
      downloadFile(`gloss-wordbook.${extension}`, content, mimeType);
      showToast('success', `Exported ${savedWords.length} words as ${extension.toUpperCase()}.`);
    },
    [savedWords, settings, showToast],
  );

  const handleImportFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const parsed = await readImportFile(file);
        if (parsed.encrypted) {
          setBackup({ content: parsed.content });
          return;
        }
        const merged = await wordService.upsertSavedWords(parsed.words);
        setSavedWords(merged);
        showToast(
          'success',
          `Imported ${parsed.words.length} word${parsed.words.length === 1 ? '' : 's'}${
            parsed.skipped ? ` (${parsed.skipped} skipped)` : ''
          }.`,
        );
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Failed to import file.');
      }
    },
    [showToast],
  );

  const handleRemoveHistoryItem = useCallback(
    async (word: string) => {
      try {
        const updated = await wordService.removeSearchFromHistory(word);
        setHistory(updated);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Could not remove history item.');
      }
    },
    [showToast],
  );

  const handleClearHistory = useCallback(async () => {
    try {
      await wordService.clearSearchHistory();
      setHistory([]);
      showToast('success', 'Lookup history cleared.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not clear history.');
    }
  }, [showToast]);

  const handleClearSaved = useCallback(async () => {
    try {
      await wordService.clearSavedWords();
      setSavedWords([]);
      setEditingWord(null);
      showToast('success', 'Wordbook cleared.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not clear wordbook.');
    }
  }, [showToast]);

  const handleClearCache = useCallback(async () => {
    const res = await sendRuntimeMessage<{ ok: boolean; error?: string }>({
      action: 'cache_clear',
    });
    if (res && !res.ok) {
      showToast('error', res.error ?? 'Could not clear cache.');
      return;
    }
    if (!res) {
      await wordService.clearDictionaryCache();
    }
    await refreshCacheAndStats();
    showToast('success', 'Dictionary cache cleared.');
  }, [refreshCacheAndStats, showToast]);

  // Audio playback with request token so stale callbacks never clear newer playback
  const playAudio = useCallback((url: string) => {
    const token = ++audioRequestIdRef.current;
    stopSpeaking();
    setAudioError(null);
    setPlayingAudioUrl(url);

    if (!hasChromeRuntime()) {
      playAudioInContext(url).then((fallback) => {
        if (token !== audioRequestIdRef.current) return;
        setPlayingAudioUrl(null);
        if (!fallback.success) {
          setAudioError(fallback.error ?? 'Could not play pronunciation audio.');
        }
      });
      return;
    }

    chrome.runtime.sendMessage(
      { action: 'play_audio', url } satisfies ExtensionMessage,
      (response?: PlayAudioResponse) => {
        if (token !== audioRequestIdRef.current) return;
        if (chrome.runtime.lastError) {
          setPlayingAudioUrl(null);
          setAudioError('Could not play pronunciation audio.');
          return;
        }
        if (!response?.success && response?.error === 'offscreen_unavailable') {
          playAudioInContext(url).then((fallback) => {
            if (token !== audioRequestIdRef.current) return;
            setPlayingAudioUrl(null);
            if (!fallback.success) {
              setAudioError(fallback.error ?? 'Could not play pronunciation audio.');
            }
          });
          return;
        }
        setPlayingAudioUrl(null);
        if (!response?.success && response?.error !== 'interrupted') {
          setAudioError(response?.error ?? 'Could not play pronunciation audio.');
        }
      },
    );
  }, []);

  const handleSpeakTts = useCallback((word: string) => {
    if (!isTtsAvailable()) {
      setAudioError('Speech synthesis is unavailable in this browser.');
      return;
    }
    const token = ++audioRequestIdRef.current;
    setAudioError(null);
    setPlayingAudioUrl(`tts:${word}`);
    const started = speakText(word, {
      accent: settingsRef.current.preferredAccent ?? 'any',
      onEnd: () => {
        if (token === audioRequestIdRef.current) setPlayingAudioUrl(null);
      },
      onError: () => {
        if (token === audioRequestIdRef.current) {
          setPlayingAudioUrl(null);
          setAudioError('Could not play speech pronunciation.');
        }
      },
    });
    if (!started && token === audioRequestIdRef.current) {
      setPlayingAudioUrl(null);
      setAudioError('Speech synthesis could not start.');
    }
  }, []);

  // Auth & Sync actions (via background service worker messages)
  const handleSignIn = useCallback(
    async (clientId?: string) => {
      setAuthBusy(true);
      setAuthState((prev) => ({ ...prev, status: 'signing_in', error: undefined }));
      const res = await sendRuntimeMessage<AuthResponse>({
        action: 'auth_sign_in',
        interactive: true,
        clientId,
      });
      setAuthBusy(false);
      if (!res) {
        setAuthState((prev) => ({
          ...prev,
          status: 'error',
          error: 'Background worker unavailable. Try reloading the extension.',
        }));
        return;
      }
      setAuthState(res.state);
      if (res.ok) {
        showToast('success', `Signed in as ${res.state.user?.email ?? 'Google user'}.`);
        void refreshAuthAndSync();
      } else if (res.error) {
        showToast('error', res.error);
      }
    },
    [refreshAuthAndSync, showToast],
  );

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    const res = await sendRuntimeMessage<AuthResponse>({ action: 'auth_sign_out' });
    setAuthBusy(false);
    if (res?.state) {
      setAuthState(res.state);
    } else {
      setAuthState(DEFAULT_AUTH_STATE);
    }
    setSyncState(DEFAULT_SYNC_STATE);
    if (!res?.ok) showToast('error', res?.error ?? 'Could not confirm sign-out.');
    else showToast('success', 'Signed out. Local words remain saved.');
  }, [showToast]);

  const handleSyncNow = useCallback(async () => {
    setSyncState((prev) => ({ ...prev, status: 'syncing', lastError: undefined }));
    const res = await sendRuntimeMessage<SyncResponse>({ action: 'sync_now', force: true });
    if (!res) {
      setSyncState((prev) => ({
        ...prev,
        status: 'error',
        lastError: 'Could not reach background sync service.',
      }));
      return;
    }
    setSyncState(res.state);
    if (res.ok) {
      showToast('success', 'Synced with Google Drive.');
      void wordService
        .getSavedWords()
        .then(setSavedWords)
        .catch(() => {});
      void refreshCacheAndStats();
    } else if (res.error) {
      showToast('error', res.error);
    }
  }, [refreshCacheAndStats, showToast]);

  const currentEntry = Array.isArray(wordData) && wordData.length > 0 ? wordData[0] : null;
  const isCurrentSaved = currentEntry
    ? savedWords.some(
        (item) => !item.deletedAt && item.word.toLowerCase() === currentEntry.word.toLowerCase(),
      )
    : false;

  const activeSavedWords = useMemo(() => savedWords.filter((w) => !w.deletedAt), [savedWords]);

  const dueCount = useMemo(
    () => activeSavedWords.filter((w) => isDueForReview(w)).length,
    [activeSavedWords],
  );

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const w of activeSavedWords) {
      for (const t of w.tags ?? []) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 8);
  }, [activeSavedWords]);

  const filteredSaved = useMemo(() => {
    const q = savedFilter.trim().toLowerCase();
    return activeSavedWords.filter((item) => {
      if (wordbookFilter === 'due' && !isDueForReview(item)) return false;
      if (wordbookFilter === 'mastered' && getWordSRS(item).status !== 'mastered') return false;
      if (wordbookFilter.startsWith('tag:')) {
        const target = wordbookFilter.slice(4).toLowerCase();
        if (!(item.tags ?? []).some((t) => t.toLowerCase() === target)) return false;
      }
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q) ||
        item.partOfSpeech.toLowerCase().includes(q) ||
        (item.notes?.toLowerCase().includes(q) ?? false) ||
        (item.contextSentence?.toLowerCase().includes(q) ?? false) ||
        (item.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeSavedWords, savedFilter, wordbookFilter]);

  const progress = learningProgress(stats);
  const showEmptyLookup = !isLoading && !wordData && !errorMessage;
  const syncBadge = getSyncBadgeStyle(syncState.status, tokens);
  const isSignedIn = authState.status === 'signed_in' && Boolean(authState.user);

  const tabs: Array<{ id: TabId; label: string; icon: typeof Search; badge?: number }> = [
    { id: 'lookup', label: 'Lookup', icon: Search },
    { id: 'wordbook', label: 'Words', icon: Bookmark, badge: activeSavedWords.length || undefined },
    { id: 'study', label: 'Study', icon: GraduationCap, badge: dueCount || undefined },
    { id: 'stats', label: 'Stats', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const doubleClickOptions: Array<{ value: DoubleClickMode; label: string }> = [
    { value: 'off', label: 'Off' },
    { value: 'alt', label: 'Alt + Dbl' },
    { value: 'always', label: 'Always' },
  ];

  const themeOptions: Array<{ value: ThemeMode; label: string }> = [
    { value: 'auto', label: 'Auto' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];

  const accentOptions: Array<{ value: AccentPreference; label: string }> = [
    { value: 'any', label: 'Any' },
    { value: 'us', label: 'US' },
    { value: 'uk', label: 'UK' },
    { value: 'au', label: 'AU' },
  ];

  const fontSizeOptions: Array<{ value: FontSizeOption; label: string }> = [
    { value: 'sm', label: 'S' },
    { value: 'md', label: 'M' },
    { value: 'lg', label: 'L' },
  ];

  return (
    <div
      style={{
        width: 400,
        maxHeight: 590,
        minHeight: 420,
        display: 'flex',
        flexDirection: 'column',
        background: tokens.bg,
        color: tokens.text,
      }}
    >
      {/* Top Header */}
      <header
        style={{
          background: tokens.surface,
          borderBottom: `1px solid ${tokens.border}`,
          padding: '11px 13px 10px 13px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          boxShadow: tokens.elevationSm,
          zIndex: 10,
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <GlossLogo size={27} />
            <h1 style={{ fontSize: 18, fontWeight: 850, letterSpacing: '-0.04em' }}>Gloss</h1>
          </div>
          <button
            type="button"
            className="gloss-rewards"
            onClick={() => setActiveTab('stats')}
            aria-description={`${progress.streak}-day streak. View stats.`}
            title={`Level ${progress.level} · ${progress.xpToNext} XP to the next level`}
          >
            <Flame size={17} fill="#ff8b36" color="#f75328" />
            {progress.streak}
            <Zap size={16} fill="#ffce32" color="#ec8e0b" />
            {progress.xp} XP
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="gloss-interactive"
              title="Open Gloss Studio"
              onClick={() =>
                void chrome.tabs.create({ url: chrome.runtime.getURL('studio/index.html') })
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                borderRadius: 8,
                fontWeight: 650,
                fontSize: 11.5,
                background: tokens.accent,
                color: '#fff',
                cursor: 'pointer',
                padding: '5px 8px',
              }}
            >
              <BookOpen size={13} /> Studio
            </button>
            {!accounts && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                title={
                  isSignedIn
                    ? `${authState.user?.email} · Sync: ${syncBadge.label}`
                    : 'Sign in with Google to sync your wordbook'
                }
                aria-label={
                  isSignedIn
                    ? `Account ${authState.user?.email}, sync ${syncBadge.label}`
                    : 'Open sync settings'
                }
                className="gloss-interactive"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 8px',
                  borderRadius: 9999,
                  border: `1px solid ${isSignedIn ? syncBadge.border : tokens.border}`,
                  background: isSignedIn ? syncBadge.bg : tokens.surfaceAlt,
                  color: isSignedIn ? syncBadge.color : tokens.textMuted,
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {syncState.status === 'syncing' ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : isSignedIn ? (
                  <Cloud size={11} />
                ) : (
                  <CloudOff size={11} />
                )}
                <span>{isSignedIn ? syncBadge.label : 'Sync'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={cycleQuickTheme}
              title={`Switch to ${resolvedMode === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle color theme"
              className="gloss-interactive"
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                border: `1px solid ${tokens.border}`,
                background: tokens.surfaceAlt,
                color: tokens.textSecondary,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {resolvedMode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>
          </div>
        </div>

        {/* 5-Tab Navigation */}
        <nav
          role="tablist"
          aria-label="Gloss sections"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(5, 1fr)',
            gap: 3,
            padding: 3,
            borderRadius: 10,
            background: tokens.surfaceAlt,
          }}
        >
          {tabs.map(({ id, label, icon: Icon, badge }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                id={`gloss-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`gloss-panel-${id}`}
                onClick={() => setActiveTab(id)}
                className="gloss-interactive"
                style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  padding: '5px 2px',
                  borderRadius: 7,
                  border: 'none',
                  background: active ? tokens.surface : 'transparent',
                  color: active ? tokens.accentText : tokens.textMuted,
                  fontSize: 11,
                  fontWeight: active ? 750 : 550,
                  cursor: 'pointer',
                  boxShadow: active ? tokens.elevationSm : 'none',
                }}
              >
                <Icon size={14} />
                <span>{label}</span>
                {badge !== undefined && badge > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 2,
                      right: 6,
                      minWidth: 14,
                      height: 14,
                      padding: '0 3px',
                      borderRadius: 9999,
                      background: id === 'study' ? '#b45309' : tokens.accent,
                      color: '#ffffff',
                      fontSize: 8.5,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      lineHeight: 1,
                    }}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Inline Toast Banner */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          style={{
            margin: '8px 12px 0 12px',
            padding: '7px 10px',
            borderRadius: 9,
            border: `1px solid ${toast.kind === 'error' ? tokens.dangerBorder : tokens.successBorder}`,
            background: toast.kind === 'error' ? tokens.dangerBg : tokens.successBg,
            color: toast.kind === 'error' ? tokens.danger : tokens.success,
            fontSize: 11.5,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {toast.kind === 'error' ? (
            <AlertCircle size={13} style={{ flexShrink: 0 }} />
          ) : (
            <CheckCircle2 size={13} style={{ flexShrink: 0 }} />
          )}
          <span style={{ flex: 1, minWidth: 0 }}>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            style={{
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              padding: 0,
              cursor: 'pointer',
              display: 'inline-flex',
            }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* ─── LOOKUP TAB ─── */}
        {activeTab === 'lookup' && (
          <div
            id="gloss-panel-lookup"
            role="tabpanel"
            aria-labelledby="gloss-tab-lookup"
            className="gloss-panel-enter"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearch(searchInput);
              }}
              className="gloss-focus-within"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 9px 7px 11px',
                borderRadius: 12,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                boxShadow: tokens.elevationSm,
              }}
            >
              {isLoading ? (
                <Loader2
                  size={15}
                  color={tokens.accent}
                  className="animate-spin"
                  style={{ flexShrink: 0 }}
                />
              ) : (
                <Search size={15} color={tokens.textMuted} style={{ flexShrink: 0 }} />
              )}
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Type any word to look up..."
                aria-label="Search for a word"
                autoFocus
                style={{
                  flex: 1,
                  border: 'none',
                  background: 'transparent',
                  color: tokens.text,
                  fontSize: 13.5,
                  outline: 'none',
                }}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: tokens.textMuted,
                    cursor: 'pointer',
                    padding: 2,
                    display: 'inline-flex',
                  }}
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="submit"
                disabled={!searchInput.trim() || isLoading}
                className="gloss-interactive"
                style={{
                  border: 'none',
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  background: searchInput.trim() ? tokens.accent : tokens.surfaceAlt,
                  color: searchInput.trim() ? '#ffffff' : tokens.textSubtle,
                  cursor: searchInput.trim() ? 'pointer' : 'default',
                }}
              >
                Go
              </button>
            </form>

            {history.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: tokens.textSubtle,
                    }}
                  >
                    <History size={11} />
                    <span>Recent</span>
                  </span>
                  {confirmHistoryClear ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <button
                        type="button"
                        onClick={() => setConfirmHistoryClear(false)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          fontSize: 11,
                          fontWeight: 500,
                          color: tokens.textMuted,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmHistoryClear(false);
                          void handleClearHistory();
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          fontSize: 11,
                          fontWeight: 700,
                          color: tokens.danger,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Confirm
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmHistoryClear(true)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        border: 'none',
                        background: 'transparent',
                        fontSize: 11,
                        fontWeight: 500,
                        color: tokens.textMuted,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <Trash2 size={11} />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {history.map((word) => (
                    <div
                      key={word}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        borderRadius: 9999,
                        background: tokens.surface,
                        border: `1px solid ${tokens.border}`,
                        fontSize: 11.5,
                        color: tokens.textSecondary,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSearch(word)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          fontWeight: 500,
                          padding: '3px 4px 3px 9px',
                          cursor: 'pointer',
                        }}
                      >
                        {word}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveHistoryItem(word)}
                        aria-label={`Remove ${word} from history`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: tokens.textSubtle,
                          padding: '3px 6px 3px 2px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                        }}
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(isLoading || wordData || errorMessage) && (
              <section
                style={{
                  borderRadius: 15,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                  overflow: 'hidden',
                  boxShadow: tokens.elevationSm,
                }}
              >
                <WordDefinitionCard
                  tokens={tokens}
                  isLoading={isLoading}
                  wordData={wordData}
                  queriedWord={queriedWord}
                  errorMessage={errorMessage}
                  audioError={audioError}
                  saveError={saveError}
                  isSaved={isCurrentSaved}
                  canGoBack={navStack.length > 0}
                  onGoBack={handleGoBack}
                  onLookupWord={(w) => void handleSearch(w, { pushHistory: true })}
                  onToggleSave={handleToggleSave}
                  playAudio={playAudio}
                  playingAudio={playingAudioUrl !== null}
                  preferredAccent={settings.preferredAccent ?? 'any'}
                  ttsFallback={settings.ttsFallback ?? true}
                  fontSize={settings.fontSize ?? 'md'}
                  compactMode={settings.compactMode ?? false}
                  showSynonymsCount={settings.showSynonymsCount ?? 5}
                  isCached={isCurrentCached}
                  sourceLabel={currentSourceLabel}
                  onSpeakTts={handleSpeakTts}
                  onBypassCache={(w) => void handleSearch(w, { bypassCache: true })}
                />
              </section>
            )}

            {showEmptyLookup && (
              <>
                <StudioLauncher
                  progress={progress}
                  goal={stats.dailyGoal}
                  words={activeSavedWords}
                />
                <section
                  style={{
                    borderRadius: 15,
                    border: `1px solid ${tokens.border}`,
                    background: tokens.surface,
                    padding: '13px 14px',
                    display: 'grid',
                    gap: 11,
                  }}
                >
                  <h2 style={{ fontSize: 14, fontWeight: 800 }}>Save words as you read</h2>
                  {[
                    {
                      icon: MousePointerClick,
                      title: 'Highlight a word on any page',
                      desc: 'Click the Gloss icon to see its meaning.',
                    },
                    {
                      icon: Keyboard,
                      title: `Press ${shortcutLabel} on a selection`,
                      desc: 'Or choose “Explain with Gloss” from the right-click menu.',
                    },
                    {
                      icon: Subtitles,
                      title: 'Click a word in subtitles',
                      desc: 'The video pauses while you read the definition.',
                    },
                  ].map(({ icon: Icon, title, desc }) => (
                    <div
                      key={title}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: tokens.accentSoft,
                          color: tokens.accentText,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={17} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: tokens.text }}>
                          {title}
                        </div>
                        <div style={{ fontSize: 11, color: tokens.textMuted }}>{desc}</div>
                      </div>
                    </div>
                  ))}
                </section>
              </>
            )}
          </div>
        )}

        {/* ─── WORDBOOK TAB ─── */}
        {activeTab === 'wordbook' && (
          <div
            id="gloss-panel-wordbook"
            role="tabpanel"
            aria-labelledby="gloss-tab-wordbook"
            className="gloss-panel-enter"
            style={{ display: 'flex', flexDirection: 'column', gap: 9 }}
          >
            {editingWord ? (
              <SavedWordEditor
                word={editingWord}
                tokens={tokens}
                onSave={handleUpdateSavedWord}
                onDelete={handleRemoveSaved}
                onClose={() => setEditingWord(null)}
              />
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div
                    className="gloss-focus-within"
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 9px',
                      borderRadius: 10,
                      border: `1px solid ${tokens.border}`,
                      background: tokens.surface,
                    }}
                  >
                    <Search size={13} color={tokens.textMuted} style={{ flexShrink: 0 }} />
                    <input
                      type="text"
                      value={savedFilter}
                      onChange={(e) => setSavedFilter(e.target.value)}
                      placeholder="Search words, notes, tags..."
                      aria-label="Filter saved words"
                      style={{
                        flex: 1,
                        border: 'none',
                        background: 'transparent',
                        color: tokens.text,
                        fontSize: 12,
                        outline: 'none',
                      }}
                    />
                    {savedFilter && (
                      <button
                        type="button"
                        onClick={() => setSavedFilter('')}
                        aria-label="Clear filter"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: tokens.textSubtle,
                          padding: 0,
                          cursor: 'pointer',
                          display: 'inline-flex',
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {/* Hidden Import File Input */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.csv,application/json,text/csv"
                    onChange={(e) => void handleImportFile(e)}
                    style={{ display: 'none' }}
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Import an encrypted, JSON or CSV wordbook"
                    aria-label="Import words"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 31,
                      height: 31,
                      borderRadius: 9,
                      border: `1px solid ${tokens.border}`,
                      background: tokens.surface,
                      color: tokens.textSecondary,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Upload size={13} />
                  </button>

                  {/* Export Dropdown */}
                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => setShowExportMenu((prev) => !prev)}
                      disabled={activeSavedWords.length === 0}
                      aria-expanded={showExportMenu}
                      aria-haspopup="menu"
                      title="Export wordbook"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '0 9px',
                        height: 31,
                        borderRadius: 9,
                        border: `1px solid ${tokens.border}`,
                        background: tokens.surface,
                        color: activeSavedWords.length ? tokens.textSecondary : tokens.textSubtle,
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: activeSavedWords.length ? 'pointer' : 'default',
                        opacity: activeSavedWords.length ? 1 : 0.52,
                      }}
                    >
                      <Download size={13} />
                      <span>Export</span>
                    </button>
                    {showExportMenu && (
                      <div
                        role="menu"
                        style={{
                          position: 'absolute',
                          right: 0,
                          top: 'calc(100% + 4px)',
                          minWidth: 130,
                          borderRadius: 10,
                          border: `1px solid ${tokens.border}`,
                          background: tokens.surface,
                          boxShadow: tokens.elevationMd,
                          padding: 4,
                          zIndex: 30,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                        }}
                      >
                        {(
                          [
                            { format: 'csv', label: 'CSV (Spreadsheet)' },
                            { format: 'anki-tsv', label: 'Anki TSV' },
                            { format: 'json', label: 'JSON backup' },
                            { format: 'encrypted', label: 'Encrypted backup' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.format}
                            type="button"
                            role="menuitem"
                            onClick={() => handleExportFormat(opt.format)}
                            style={{
                              textAlign: 'left',
                              border: 'none',
                              borderRadius: 7,
                              background: 'transparent',
                              color: tokens.textSecondary,
                              fontSize: 12,
                              fontWeight: 500,
                              padding: '6px 9px',
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Filter Chips */}
                {activeSavedWords.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {(
                      [
                        { id: 'all', label: `All (${activeSavedWords.length})` },
                        { id: 'due', label: `Due (${dueCount})` },
                        {
                          id: 'mastered',
                          label: `Mastered (${
                            activeSavedWords.filter((w) => getWordSRS(w).status === 'mastered')
                              .length
                          })`,
                        },
                      ] as Array<{ id: WordbookFilter; label: string }>
                    ).map((chip) => {
                      const active = wordbookFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setWordbookFilter(chip.id)}
                          style={{
                            border: `1px solid ${active ? tokens.accentBorder : tokens.border}`,
                            background: active ? tokens.accentSoft : tokens.surface,
                            color: active ? tokens.accentText : tokens.textMuted,
                            borderRadius: 9999,
                            padding: '2px 9px',
                            fontSize: 11,
                            fontWeight: active ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                    {availableTags.map((tag) => {
                      const id: WordbookFilter = `tag:${tag}`;
                      const active = wordbookFilter === id;
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setWordbookFilter(active ? 'all' : id)}
                          style={{
                            border: `1px solid ${active ? tokens.accentBorder : tokens.border}`,
                            background: active ? tokens.accentSoft : tokens.surface,
                            color: active ? tokens.accentText : tokens.textSubtle,
                            borderRadius: 9999,
                            padding: '2px 8px',
                            fontSize: 10.5,
                            fontWeight: active ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                )}

                {filteredSaved.length === 0 ? (
                  <div
                    style={{
                      borderRadius: 15,
                      border: `1px dashed ${tokens.border}`,
                      background: tokens.surface,
                      padding: '28px 18px',
                      textAlign: 'center',
                    }}
                  >
                    <Bookmark
                      size={24}
                      color={tokens.textSubtle}
                      style={{ margin: '0 auto 9px auto', display: 'block' }}
                    />
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: tokens.text }}>
                      {activeSavedWords.length === 0
                        ? 'Your wordbook is empty'
                        : 'No matching words'}
                    </div>
                    <p style={{ margin: '4px 0 0 0', fontSize: 11.5, color: tokens.textMuted }}>
                      {activeSavedWords.length === 0
                        ? 'Bookmark definitions as you browse or import a wordbook backup.'
                        : 'Try clearing your search or choosing a different filter.'}
                    </p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {filteredSaved.map((item) => {
                      const srs = getWordSRS(item);
                      const due = isDueForReview(item);
                      return (
                        <div
                          key={item.word}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '10px 11px',
                            borderRadius: 12,
                            border: `1px solid ${tokens.border}`,
                            background: tokens.surface,
                            boxShadow: tokens.elevationSm,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => void handleSearch(item.word)}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              border: 'none',
                              background: 'transparent',
                              textAlign: 'left',
                              padding: 0,
                              cursor: 'pointer',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 5,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span style={{ fontSize: 13.5, fontWeight: 700, color: tokens.text }}>
                                {item.word}
                              </span>
                              {item.partOfSpeech && (
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    background: tokens.accentSoft,
                                    color: tokens.accentText,
                                  }}
                                >
                                  {item.partOfSpeech}
                                </span>
                              )}
                              {srs.status === 'mastered' ? (
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    background: tokens.masteredBg,
                                    color: tokens.mastered,
                                  }}
                                >
                                  Mastered
                                </span>
                              ) : due ? (
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    padding: '1px 5px',
                                    borderRadius: 4,
                                    background: tokens.warningBg,
                                    color: tokens.warning,
                                  }}
                                >
                                  Due
                                </span>
                              ) : null}
                            </div>
                            <p
                              style={{
                                margin: '3px 0 0 0',
                                fontSize: 11.5,
                                color: tokens.textMuted,
                                lineHeight: 1.4,
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              }}
                            >
                              {item.definition}
                            </p>
                            {(item.notes || (item.tags && item.tags.length > 0)) && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: 4,
                                  marginTop: 5,
                                }}
                              >
                                {item.tags?.slice(0, 3).map((tag) => (
                                  <span
                                    key={tag}
                                    style={{
                                      fontSize: 9.5,
                                      fontWeight: 600,
                                      padding: '1px 5px',
                                      borderRadius: 4,
                                      background: tokens.surfaceAlt,
                                      color: tokens.textSubtle,
                                    }}
                                  >
                                    #{tag}
                                  </span>
                                ))}
                                {item.notes && (
                                  <span
                                    style={{
                                      fontSize: 10.5,
                                      color: tokens.textSubtle,
                                      fontStyle: 'italic',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                      maxWidth: 180,
                                    }}
                                  >
                                    {item.notes}
                                  </span>
                                )}
                              </div>
                            )}
                          </button>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <button
                              type="button"
                              onClick={() => setEditingWord(item)}
                              aria-label={`Edit ${item.word}`}
                              title="Edit notes, tags & context"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: tokens.textMuted,
                                cursor: 'pointer',
                                padding: 4,
                                borderRadius: 6,
                              }}
                            >
                              <Pencil size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ─── STUDY TAB ─── */}
        {activeTab === 'study' && (
          <div
            id="gloss-panel-study"
            role="tabpanel"
            aria-labelledby="gloss-tab-study"
            style={{ display: 'grid', gap: 10 }}
          >
            <StudioLauncher
              progress={progress}
              goal={stats.dailyGoal}
              words={activeSavedWords}
              compact
            />
            <StudyPanel
              tokens={tokens}
              savedWords={activeSavedWords}
              ttsFallback={settings.ttsFallback ?? true}
              onRateWord={handleRateWord}
              onPlayAudio={playAudio}
              onSpeakTts={handleSpeakTts}
              onOpenLookup={() => setActiveTab('lookup')}
            />
          </div>
        )}

        {/* ─── STATS TAB ─── */}
        {activeTab === 'stats' && (
          <div id="gloss-panel-stats" role="tabpanel" aria-labelledby="gloss-tab-stats">
            <StatsPanel
              tokens={tokens}
              savedWords={activeSavedWords}
              stats={stats}
              cacheStats={cacheStats}
              onClearCache={handleClearCache}
              onOpenStudy={() => setActiveTab('study')}
            />
          </div>
        )}

        {/* ─── SETTINGS TAB ─── */}
        {activeTab === 'settings' && (
          <div
            id="gloss-panel-settings"
            role="tabpanel"
            aria-labelledby="gloss-tab-settings"
            className="gloss-panel-enter"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            {/* Google Account & Cloud Sync */}
            {!accounts && (
              <SyncAuthCard
                tokens={tokens}
                authState={authState}
                syncState={syncState}
                autoSync={settings.autoSync ?? false}
                googleClientId={settings.googleClientId ?? ''}
                isBusy={authBusy}
                onSignIn={(clientId) => void handleSignIn(clientId)}
                onSignOut={() => void handleSignOut()}
                onSyncNow={() => void handleSyncNow()}
                onToggleAutoSync={() => updateSettings({ autoSync: !settings.autoSync })}
                onSaveClientId={(clientId) => {
                  updateSettings({ googleClientId: clientId || undefined });
                  showToast(
                    'success',
                    clientId ? 'OAuth Client ID saved.' : 'Cleared custom OAuth Client ID.',
                  );
                }}
              />
            )}

            {/* Lookup & Subtitles */}
            <section
              style={{
                borderRadius: 14,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                overflow: 'hidden',
                boxShadow: tokens.elevationSm,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '11px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <MousePointerClick size={15} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                      Quick-lookup pill
                    </div>
                    <div style={{ fontSize: 11, color: tokens.textMuted }}>
                      Show Gloss icon on text selection
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.showSelectionButton}
                  label="Show quick-lookup icon"
                  onChange={() =>
                    updateSettings({ showSelectionButton: !settings.showSelectionButton })
                  }
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>

              <div
                style={{
                  padding: '11px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                    Double-click mode
                  </div>
                  <div style={{ fontSize: 11, color: tokens.textMuted }}>
                    Look up words instantly on double-click
                  </div>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Double-click lookup mode"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 3,
                    padding: 3,
                    borderRadius: 9,
                    background: tokens.surfaceAlt,
                  }}
                >
                  {doubleClickOptions.map((opt) => {
                    const active = settings.doubleClickMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateSettings({ doubleClickMode: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 6,
                          padding: '5px 8px',
                          fontSize: 11.5,
                          fontWeight: active ? 700 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                          boxShadow: active ? tokens.elevationSm : 'none',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '11px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <Subtitles size={15} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                      Subtitle Mode
                    </div>
                    <div style={{ fontSize: 11, color: tokens.textMuted }}>
                      Click words in video captions
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.subtitleModeEnabled}
                  label="Enable subtitle mode"
                  onChange={() =>
                    updateSettings({ subtitleModeEnabled: !settings.subtitleModeEnabled })
                  }
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '11px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <PauseCircle size={15} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                      Auto-pause video
                    </div>
                    <div style={{ fontSize: 11, color: tokens.textMuted }}>
                      Pause on lookup, resume when closed
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.autoPauseVideo}
                  disabled={!settings.subtitleModeEnabled}
                  label="Auto-pause video on subtitle lookup"
                  onChange={() => updateSettings({ autoPauseVideo: !settings.autoPauseVideo })}
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '11px 13px',
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                    Save context sentence
                  </div>
                  <div style={{ fontSize: 11, color: tokens.textMuted }}>
                    Save page links and titles with lookups, plus sentences with bookmarks
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.saveContextSentence ?? true}
                  label="Save context sentence"
                  onChange={() =>
                    updateSettings({
                      saveContextSentence: !(settings.saveContextSentence ?? true),
                    })
                  }
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>
            </section>

            {/* Pronunciation & Appearance */}
            <section
              style={{
                borderRadius: 14,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                overflow: 'hidden',
                boxShadow: tokens.elevationSm,
              }}
            >
              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                  Preferred accent
                </span>
                <div
                  role="radiogroup"
                  aria-label="Preferred accent"
                  style={{
                    display: 'inline-grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 2,
                    padding: 2,
                    borderRadius: 8,
                    background: tokens.surfaceAlt,
                  }}
                >
                  {accentOptions.map((opt) => {
                    const active = (settings.preferredAccent ?? 'any') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateSettings({ preferredAccent: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 6,
                          padding: '4px 9px',
                          fontSize: 11,
                          fontWeight: active ? 700 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Volume2 size={14} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                      TTS fallback
                    </div>
                    <div style={{ fontSize: 11, color: tokens.textMuted }}>
                      Browser voice when audio is missing
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.ttsFallback ?? true}
                  label="Enable TTS fallback"
                  onChange={() => updateSettings({ ttsFallback: !(settings.ttsFallback ?? true) })}
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                  Font size
                </span>
                <div
                  role="radiogroup"
                  aria-label="Font size"
                  style={{
                    display: 'inline-grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 2,
                    padding: 2,
                    borderRadius: 8,
                    background: tokens.surfaceAlt,
                  }}
                >
                  {fontSizeOptions.map((opt) => {
                    const active = (settings.fontSize ?? 'md') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateSettings({ fontSize: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 6,
                          padding: '4px 11px',
                          fontSize: 11,
                          fontWeight: active ? 700 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                    Compact mode
                  </div>
                  <div style={{ fontSize: 11, color: tokens.textMuted }}>
                    Tighter spacing inside definition cards
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.compactMode ?? false}
                  label="Toggle compact mode"
                  onChange={() => updateSettings({ compactMode: !(settings.compactMode ?? false) })}
                  accent={tokens.accent}
                  offBg={tokens.surfaceHover}
                />
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>Theme</span>
                <div
                  role="radiogroup"
                  aria-label="Color theme"
                  style={{
                    display: 'inline-grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 2,
                    padding: 2,
                    borderRadius: 8,
                    background: tokens.surfaceAlt,
                  }}
                >
                  {themeOptions.map((opt) => {
                    const active = settings.theme === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => updateSettings({ theme: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 6,
                          padding: '4px 9px',
                          fontSize: 11,
                          fontWeight: active ? 700 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                    Daily review goal
                  </div>
                  <div style={{ fontSize: 11, color: tokens.textMuted }}>
                    Target reviews per day
                  </div>
                </div>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={draftGoal ?? stats.dailyGoal}
                  onBlur={() => setDraftGoal(undefined)}
                  aria-label="Daily review goal"
                  onChange={(e) => {
                    setDraftGoal(e.target.value);
                    const parsed = e.target.valueAsNumber;
                    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 200) {
                      setStats((current) => ({ ...current, dailyGoal: parsed }));
                      void wordService.setDailyGoal(parsed).catch(() => {
                        void refreshCacheAndStats();
                        showToast('error', 'Could not save the daily goal.');
                      });
                    }
                  }}
                  style={{
                    width: 62,
                    padding: '4px 7px',
                    borderRadius: 7,
                    border: `1px solid ${tokens.border}`,
                    background: tokens.surfaceAlt,
                    color: tokens.text,
                    fontSize: 12,
                    fontWeight: 600,
                    textAlign: 'center',
                  }}
                />
              </div>

              <div
                style={{
                  padding: '10px 13px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                    Keyboard shortcut
                  </div>
                  <div style={{ fontSize: 11, color: tokens.textMuted }}>
                    Current:{' '}
                    <strong style={{ color: tokens.textSecondary }}>{shortcutLabel}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void sendRuntimeMessage({ action: 'open_shortcuts' });
                  }}
                  style={{
                    border: `1px solid ${tokens.border}`,
                    background: tokens.surfaceAlt,
                    color: tokens.textSecondary,
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Customize
                </button>
              </div>
            </section>

            {/* Cache + Safe Destructive Controls */}
            <section
              style={{
                borderRadius: 14,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                padding: '10px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <Database size={14} color={tokens.textMuted} />
                  <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    Cache:{' '}
                    <strong style={{ color: tokens.textSecondary }}>
                      {cacheStats
                        ? `${cacheStats.entries} entries (${formatBytes(cacheStats.approxBytes)})`
                        : '—'}
                    </strong>
                  </div>
                </div>
                <ConfirmButton
                  label="Clear cache"
                  confirmLabel="Clear"
                  disabled={!cacheStats || cacheStats.entries === 0}
                  tokens={tokens}
                  onConfirm={() => void handleClearCache()}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                <ConfirmButton
                  label="Clear history"
                  confirmLabel="Clear"
                  disabled={history.length === 0}
                  tokens={tokens}
                  onConfirm={() => void handleClearHistory()}
                />
                <ConfirmButton
                  label="Clear wordbook"
                  confirmLabel="Wipe all"
                  danger
                  disabled={activeSavedWords.length === 0}
                  tokens={tokens}
                  onConfirm={() => void handleClearSaved()}
                />
              </div>
            </section>
          </div>
        )}
      </main>
      {backup && (
        <BackupDialog
          action={backup}
          data={async () => {
            const practice = accounts
              ? (await readAccount()).data.practice
              : await decryptPractice(
                  (await chrome.storage.local.get('glossPracticeVault')).glossPracticeVault as
                    | string
                    | undefined,
                );
            return {
              savedWords: activeSavedWords,
              stats,
              ...(practice?.length ? { practice } : {}),
            };
          }}
          dark={resolvedMode === 'dark'}
          notice={
            accounts
              ? 'This file is separate from your account. Keep the backup passphrase safe.'
              : 'Local words stay readable on this device. Drive encryption is managed separately in Studio.'
          }
          onClose={() => setBackup(null)}
          onRestore={async (data) => {
            const merged = await wordService.upsertSavedWords(
              data.savedWords,
              data.stats,
              data.practice,
            );
            setSavedWords(merged);
            showToast('success', 'Backup merged with your wordbook.');
          }}
        />
      )}
    </div>
  );
};

export default ToolBarUI;
