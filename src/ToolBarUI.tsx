import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  History,
  Keyboard,
  Loader2,
  Moon,
  MousePointerClick,
  PauseCircle,
  Search,
  Settings,
  Subtitles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { GlossLogo } from './components/GlossLogo';
import { WordDefinitionCard } from './components/WordDefinitionCard';
import {
  formatSavedWordsCsv,
  normalizeSettings,
  playAudioInContext,
  wordService,
} from './services/wordService';
import { getThemeTokens } from './styles/theme';
import { DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryEntry,
  DictionaryResponse,
  DoubleClickMode,
  ExtensionMessage,
  ExtensionSettings,
  PlayAudioResponse,
  SavedWord,
  ThemeMode,
} from './types/wordType';
import './index.css';

type TabId = 'lookup' | 'saved' | 'settings';

interface HistorySnapshot {
  word: string;
  data: DictionaryResponse | null;
  error: string | null;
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

const ToolBarUI = () => {
  const [activeTab, setActiveTab] = useState<TabId>('lookup');
  const [searchInput, setSearchInput] = useState('');
  const [savedFilter, setSavedFilter] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [queriedWord, setQueriedWord] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl+Shift+E');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [navStack, setNavStack] = useState<HistorySnapshot[]>([]);
  const [prefersDark, setPrefersDark] = useState(() =>
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  const currentSnapshotRef = useRef<HistorySnapshot | null>(null);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    wordService.getSearchHistory().then(setHistory).catch(() => setHistory([]));
    wordService.getSavedWords().then(setSavedWords).catch(() => setSavedWords([]));
    wordService.getSettings().then(setSettings).catch(() => setSettings(DEFAULT_SETTINGS));

    chrome.storage.local.get('currentSelectionExplanation', (result) => {
      if (result.currentSelectionExplanation) {
        const data = result.currentSelectionExplanation as DictionaryResponse;
        setWordData(data);
        const word = Array.isArray(data) ? (data[0]?.word ?? '') : (data.queriedWord ?? '');
        setQueriedWord(word);
        currentSnapshotRef.current = { word, data, error: null };
      }
    });

    chrome.commands?.getAll?.((commands) => {
      const triggerCmd = commands.find((c) => c.name === 'trigger_popup');
      if (triggerCmd?.shortcut) setShortcutLabel(triggerCmd.shortcut);
    });
  }, []);

  const resolvedMode =
    settings.theme === 'auto' ? (prefersDark ? 'dark' : 'light') : settings.theme;
  const tokens = getThemeTokens(resolvedMode);

  const updateSettings = useCallback((patch: Partial<ExtensionSettings>) => {
    setSettings((prev) => {
      const next = normalizeSettings({ ...prev, ...patch });
      void wordService.saveSettings(next);
      return next;
    });
  }, []);

  const cycleQuickTheme = useCallback(() => {
    const nextTheme: ThemeMode = resolvedMode === 'dark' ? 'light' : 'dark';
    updateSettings({ theme: nextTheme });
  }, [resolvedMode, updateSettings]);

  const handleSearch = useCallback(
    async (wordToSearch: string, options?: { pushHistory?: boolean }) => {
      const word = wordToSearch.trim();
      if (!word) return;

      if (options?.pushHistory && currentSnapshotRef.current) {
        setNavStack((prev) => [...prev.slice(-8), currentSnapshotRef.current!]);
      } else if (!options?.pushHistory) {
        setNavStack([]);
      }

      setActiveTab('lookup');
      setIsLoading(true);
      setErrorMessage(null);
      setAudioError(null);
      setPlayingAudioUrl(null);
      setSearchInput(word);
      setQueriedWord(word);

      try {
        const data = await wordService.fetchWordExplanation(word);
        setWordData(data);
        currentSnapshotRef.current = { word, data, error: null };
        if (Array.isArray(data) && data.length > 0) {
          const updatedHistory = await wordService.saveSearchToHistory(data[0].word || word);
          setHistory(updatedHistory);
        }
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : 'Unable to look up this word right now.';
        setWordData(null);
        setErrorMessage(msg);
        currentSnapshotRef.current = { word, data: null, error: msg };
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const handleGoBack = useCallback(() => {
    setNavStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setQueriedWord(previous.word);
      setSearchInput(previous.word);
      setWordData(previous.data);
      setErrorMessage(previous.error);
      currentSnapshotRef.current = previous;
      setIsLoading(false);
      return prev.slice(0, -1);
    });
  }, []);

  const handleToggleSave = useCallback((entry: DictionaryEntry) => {
    wordService
      .toggleSavedWord(entry)
      .then(({ list }) => setSavedWords(list))
      .catch(() => {});
  }, []);

  const handleRemoveSaved = useCallback(async (word: string) => {
    const list = await wordService.removeSavedWord(word);
    setSavedWords(list);
  }, []);

  const handleExportSaved = useCallback(() => {
    if (savedWords.length === 0) return;
    const csv = formatSavedWordsCsv(savedWords);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gloss-saved-words.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [savedWords]);

  const handleRemoveHistoryItem = useCallback(async (word: string) => {
    const updated = await wordService.removeSearchFromHistory(word);
    setHistory(updated);
  }, []);

  const handleClearHistory = useCallback(async () => {
    await wordService.clearSearchHistory();
    setHistory([]);
  }, []);

  const handleClearSaved = useCallback(async () => {
    await wordService.clearSavedWords();
    setSavedWords([]);
  }, []);

  const playAudio = useCallback((url: string) => {
    setAudioError(null);
    setPlayingAudioUrl(url);

    chrome.runtime.sendMessage(
      { action: 'play_audio', url } satisfies ExtensionMessage,
      (response?: PlayAudioResponse) => {
        if (chrome.runtime.lastError) {
          setPlayingAudioUrl(null);
          setAudioError('Could not play pronunciation audio.');
          return;
        }
        if (!response?.success && response?.error === 'offscreen_unavailable') {
          playAudioInContext(url).then((fallback) => {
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

  const currentEntry = Array.isArray(wordData) && wordData.length > 0 ? wordData[0] : null;
  const isCurrentSaved = currentEntry
    ? savedWords.some((item) => item.word.toLowerCase() === currentEntry.word.toLowerCase())
    : false;

  const filteredSaved = savedFilter.trim()
    ? savedWords.filter((item) => {
        const q = savedFilter.trim().toLowerCase();
        return item.word.toLowerCase().includes(q) || item.definition.toLowerCase().includes(q);
      })
    : savedWords;

  const showEmptyLookup = !isLoading && !wordData && !errorMessage;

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

  return (
    <div
      style={{
        width: 416,
        maxHeight: 580,
        minHeight: 400,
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
          padding: '14px 16px 12px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <GlossLogo size={26} />
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 750,
                  letterSpacing: '-0.025em',
                  color: tokens.text,
                  lineHeight: 1.15,
                }}
              >
                Gloss
              </h1>
              <span style={{ fontSize: 11, color: tokens.textMuted }}>
                Web &amp; subtitle dictionary
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={cycleQuickTheme}
              title={`Switch to ${resolvedMode === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle color theme"
              style={{
                width: 30,
                height: 30,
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
              {resolvedMode === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        </div>

        {/* Segmented Tabs */}
        <nav
          aria-label="Gloss sections"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 4,
            padding: 3,
            borderRadius: 10,
            background: tokens.surfaceAlt,
          }}
        >
          {(
            [
              { id: 'lookup', label: 'Lookup', icon: Search },
              { id: 'saved', label: `Saved${savedWords.length ? ` (${savedWords.length})` : ''}`, icon: Bookmark },
              { id: 'settings', label: 'Settings', icon: Settings },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '6px 8px',
                  borderRadius: 8,
                  border: 'none',
                  background: active ? tokens.surface : 'transparent',
                  color: active ? tokens.text : tokens.textMuted,
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  boxShadow: active ? '0 1px 3px rgba(15, 23, 42, 0.12)' : 'none',
                  transition: 'all 0.14s ease',
                }}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {/* ─── LOOKUP TAB ─── */}
        {activeTab === 'lookup' && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearch(searchInput);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px 8px 12px',
                borderRadius: 12,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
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
                style={{
                  border: 'none',
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  background: searchInput.trim() ? tokens.accent : tokens.surfaceAlt,
                  color: searchInput.trim() ? '#ffffff' : tokens.textSubtle,
                  cursor: searchInput.trim() ? 'pointer' : 'default',
                  transition: 'all 0.14s ease',
                }}
              >
                Go
              </button>
            </form>

            {history.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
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
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: tokens.textMuted,
                    }}
                  >
                    <History size={11} />
                    <span>Recent</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleClearHistory()}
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
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {history.map((word) => (
                    <div
                      key={word}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        borderRadius: 9999,
                        background: tokens.surface,
                        border: `1px solid ${tokens.border}`,
                        fontSize: 12,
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
                          padding: '3px 4px 3px 10px',
                          cursor: 'pointer',
                        }}
                      >
                        {word}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveHistoryItem(word)}
                        aria-label={`Remove ${word}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: tokens.textSubtle,
                          padding: '3px 7px 3px 2px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(isLoading || wordData || errorMessage) && (
              <section
                style={{
                  borderRadius: 16,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                  overflow: 'hidden',
                  boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
                }}
              >
                <WordDefinitionCard
                  tokens={tokens}
                  isLoading={isLoading}
                  wordData={wordData}
                  queriedWord={queriedWord}
                  errorMessage={errorMessage}
                  audioError={audioError}
                  isSaved={isCurrentSaved}
                  canGoBack={navStack.length > 0}
                  onGoBack={handleGoBack}
                  onLookupWord={(w) => void handleSearch(w, { pushHistory: true })}
                  onToggleSave={handleToggleSave}
                  playAudio={playAudio}
                  playingAudio={playingAudioUrl !== null}
                />
              </section>
            )}

            {showEmptyLookup && (
              <section
                style={{
                  borderRadius: 16,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                  padding: 18,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ textAlign: 'center' }}>
                  <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: tokens.text }}>
                    3 effortless ways to use Gloss
                  </h2>
                  <p style={{ margin: '4px 0 0 0', fontSize: 12, color: tokens.textMuted }}>
                    Works on articles, docs, embedded apps &amp; movie subtitles.
                  </p>
                </div>

                {[
                  {
                    icon: MousePointerClick,
                    title: 'Highlight & click the Gloss icon',
                    desc: 'Select any word on a page—no shortcut needed.',
                  },
                  {
                    icon: Keyboard,
                    title: `Shortcut: ${shortcutLabel}`,
                    desc: 'Or right-click selected text → Explain with Gloss.',
                  },
                  {
                    icon: Subtitles,
                    title: 'Click words in movie subtitles',
                    desc: 'Auto-pauses playback and resumes when closed.',
                  },
                ].map(({ icon: Icon, title, desc }) => (
                  <div
                    key={title}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '9px 10px',
                      borderRadius: 10,
                      background: tokens.surfaceAlt,
                    }}
                  >
                    <div
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        background: tokens.accentSoft,
                        color: tokens.accentText,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={15} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
                        {title}
                      </div>
                      <div style={{ fontSize: 11.5, color: tokens.textMuted }}>{desc}</div>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {/* ─── SAVED TAB ─── */}
        {activeTab === 'saved' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 10px',
                  borderRadius: 10,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                }}
              >
                <Search size={13} color={tokens.textMuted} />
                <input
                  type="text"
                  value={savedFilter}
                  onChange={(e) => setSavedFilter(e.target.value)}
                  placeholder="Filter saved words..."
                  style={{
                    flex: 1,
                    border: 'none',
                    background: 'transparent',
                    color: tokens.text,
                    fontSize: 12.5,
                    outline: 'none',
                  }}
                />
              </div>
              <button
                type="button"
                onClick={handleExportSaved}
                disabled={savedWords.length === 0}
                title="Export saved words as CSV (for Anki / flashcards)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '7px 10px',
                  borderRadius: 10,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                  color: savedWords.length ? tokens.textSecondary : tokens.textSubtle,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: savedWords.length ? 'pointer' : 'default',
                  opacity: savedWords.length ? 1 : 0.55,
                }}
              >
                <Download size={13} />
                <span>CSV</span>
              </button>
            </div>

            {filteredSaved.length === 0 ? (
              <div
                style={{
                  borderRadius: 16,
                  border: `1px dashed ${tokens.border}`,
                  background: tokens.surface,
                  padding: '32px 20px',
                  textAlign: 'center',
                }}
              >
                <Bookmark
                  size={24}
                  color={tokens.textSubtle}
                  style={{ margin: '0 auto 10px auto', display: 'block' }}
                />
                <div style={{ fontSize: 13.5, fontWeight: 600, color: tokens.text }}>
                  {savedWords.length === 0 ? 'Your wordbook is empty' : 'No matching saved words'}
                </div>
                <p style={{ margin: '5px 0 0 0', fontSize: 12, color: tokens.textMuted }}>
                  {savedWords.length === 0
                    ? 'Tap the bookmark icon on any definition to save it for later review.'
                    : 'Try a different filter query.'}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredSaved.map((item) => (
                  <div
                    key={item.word}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '11px 12px',
                      borderRadius: 12,
                      border: `1px solid ${tokens.border}`,
                      background: tokens.surface,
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: tokens.text }}>
                          {item.word}
                        </span>
                        {item.partOfSpeech && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              padding: '1px 6px',
                              borderRadius: 5,
                              background: tokens.accentSoft,
                              color: tokens.accentText,
                            }}
                          >
                            {item.partOfSpeech}
                          </span>
                        )}
                      </div>
                      <p
                        style={{
                          margin: '4px 0 0 0',
                          fontSize: 12,
                          color: tokens.textMuted,
                          lineHeight: 1.45,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {item.definition}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveSaved(item.word)}
                      aria-label={`Remove ${item.word}`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: tokens.textSubtle,
                        cursor: 'pointer',
                        padding: 4,
                        borderRadius: 6,
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ─── SETTINGS TAB ─── */}
        {activeTab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <section
              style={{
                borderRadius: 14,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                overflow: 'hidden',
              }}
            >
              {/* Selection button */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 14px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <MousePointerClick size={16} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>
                      Quick-lookup icon
                    </div>
                    <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      Show a tiny Gloss button on text selection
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

              {/* Double-click mode */}
              <div
                style={{
                  padding: '12px 14px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>
                    Double-click lookup
                  </div>
                  <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    Look up a word immediately when double-clicked
                  </div>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 4,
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
                        onClick={() => updateSettings({ doubleClickMode: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 7,
                          padding: '5px 8px',
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                          boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.12)' : 'none',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Subtitle Mode */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 14px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Subtitles size={16} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>
                      Subtitle Mode
                    </div>
                    <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      Click words in video player captions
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

              {/* Auto-pause */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <PauseCircle size={16} color={tokens.accentText} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>
                      Auto-pause video
                    </div>
                    <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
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
            </section>

            {/* Theme + Shortcut */}
            <section
              style={{
                borderRadius: 14,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '12px 14px',
                  borderBottom: `1px solid ${tokens.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>Theme</span>
                <div
                  style={{
                    display: 'inline-grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 3,
                    padding: 3,
                    borderRadius: 9,
                    background: tokens.surfaceAlt,
                  }}
                >
                  {themeOptions.map((opt) => {
                    const active = settings.theme === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updateSettings({ theme: opt.value })}
                        style={{
                          border: 'none',
                          borderRadius: 6,
                          padding: '4px 10px',
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          background: active ? tokens.surface : 'transparent',
                          color: active ? tokens.text : tokens.textMuted,
                          cursor: 'pointer',
                          boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.12)' : 'none',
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
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: tokens.text }}>
                    Keyboard shortcut
                  </div>
                  <div style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    Current: <strong style={{ color: tokens.textSecondary }}>{shortcutLabel}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    chrome.runtime.sendMessage({ action: 'open_shortcuts' } satisfies ExtensionMessage);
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

            {/* Danger Actions */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                disabled={history.length === 0}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surface,
                  color: history.length ? tokens.textSecondary : tokens.textSubtle,
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: history.length ? 'pointer' : 'default',
                  opacity: history.length ? 1 : 0.55,
                }}
              >
                <Trash2 size={12} />
                <span>Clear history</span>
              </button>
              <button
                type="button"
                onClick={() => void handleClearSaved()}
                disabled={savedWords.length === 0}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: `1px solid ${tokens.dangerBorder}`,
                  background: tokens.dangerBg,
                  color: tokens.danger,
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: savedWords.length ? 'pointer' : 'default',
                  opacity: savedWords.length ? 1 : 0.55,
                }}
              >
                <Trash2 size={12} />
                <span>Clear saved</span>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default ToolBarUI;
