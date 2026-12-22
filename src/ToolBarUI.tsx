import { useCallback, useEffect, useState } from 'react';
import { BookOpen, History, PauseCircle, Search, Subtitles, Trash2, X } from 'lucide-react';
import { WordDefinitionCard } from './components/WordDefinitionCard';
import { wordService } from './services/wordService';
import { DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryResponse,
  ExtensionMessage,
  ExtensionSettings,
  PlayAudioResponse,
} from './types/wordType';
import './index.css';

const ToolBarUI = () => {
  const [searchInput, setSearchInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl+Shift+E');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    wordService
      .getSearchHistory()
      .then(setHistory)
      .catch(() => setHistory([]));

    wordService
      .getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS));

    chrome.storage.local.get('currentSelectionExplanation', (result) => {
      if (result.currentSelectionExplanation) {
        setWordData(result.currentSelectionExplanation as DictionaryResponse);
      }
    });

    chrome.commands?.getAll?.((commands) => {
      const triggerCmd = commands.find((c) => c.name === 'trigger_popup');
      if (triggerCmd?.shortcut) {
        setShortcutLabel(triggerCmd.shortcut);
      }
    });
  }, []);

  const toggleSetting = useCallback(async (key: keyof ExtensionSettings) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      void wordService.saveSettings({ [key]: next[key] });
      return next;
    });
  }, []);

  const handleSearch = useCallback(async (wordToSearch: string) => {
    const word = wordToSearch.trim();
    if (!word) return;

    setIsLoading(true);
    setErrorMessage(null);
    setAudioError(null);
    setPlayingAudioUrl(null);
    setSearchInput(word);

    try {
      const data = await wordService.fetchWordExplanation(word);
      setWordData(data);
      if (Array.isArray(data) && data.length > 0) {
        const updatedHistory = await wordService.saveSearchToHistory(data[0].word || word);
        setHistory(updatedHistory);
      }
    } catch (error) {
      setWordData(null);
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to look up this word right now.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleRemoveHistoryItem = useCallback(async (word: string) => {
    const updated = await wordService.removeSearchFromHistory(word);
    setHistory(updated);
  }, []);

  const handleClearHistory = useCallback(async () => {
    await wordService.clearSearchHistory();
    setHistory([]);
  }, []);

  const playAudio = useCallback((url: string) => {
    setAudioError(null);
    setPlayingAudioUrl(url);

    chrome.runtime.sendMessage(
      { action: 'play_audio', url } satisfies ExtensionMessage,
      (response?: PlayAudioResponse) => {
        setPlayingAudioUrl(null);
        if (chrome.runtime.lastError) {
          setAudioError('Could not play pronunciation audio.');
          return;
        }
        if (!response?.success && response?.error !== 'interrupted') {
          setAudioError(response?.error ?? 'Could not play pronunciation audio.');
        }
      },
    );
  }, []);

  const showEmptyState = !isLoading && !wordData && !errorMessage;

  return (
    <div className="flex max-h-[580px] min-h-[340px] w-[400px] flex-col bg-slate-50 font-sans text-slate-900">
      {/* Header & Search */}
      <header className="flex flex-col gap-3 border-b border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/icons/icon-32.png" alt="Gloss" className="h-6 w-6 rounded-md" />
            <h1 className="text-base font-bold tracking-tight text-slate-900">Gloss</h1>
          </div>
          <kbd
            title="Keyboard shortcut (customize at chrome://extensions/shortcuts)"
            className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
          >
            {shortcutLabel}
          </kbd>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSearch(searchInput);
          }}
          className="relative flex items-center"
        >
          <Search
            size={15}
            className="pointer-events-none absolute left-3 text-slate-400"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Type a word to look up..."
            aria-label="Search for a word"
            autoFocus
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-8 pl-9 text-sm text-slate-900 shadow-xs transition outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute right-2 rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            >
              <X size={14} />
            </button>
          )}
        </form>

        {/* Movie Subtitle Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleSetting('subtitleModeEnabled')}
            aria-pressed={settings.subtitleModeEnabled}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition ${
              settings.subtitleModeEnabled
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Subtitles size={13} />
            <span>Subtitle Mode: {settings.subtitleModeEnabled ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleSetting('autoPauseVideo')}
            disabled={!settings.subtitleModeEnabled}
            aria-pressed={settings.autoPauseVideo}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
              settings.autoPauseVideo && settings.subtitleModeEnabled
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
            }`}
          >
            <PauseCircle size={13} />
            <span>Auto-pause</span>
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {history.length > 0 && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                <History size={12} />
                <span>Recent Searches</span>
              </div>
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                <Trash2 size={11} />
                <span>Clear</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {history.map((word) => (
                <div
                  key={word}
                  className="group flex items-center rounded-full bg-slate-200/80 text-[12.5px] text-slate-700 transition hover:bg-slate-300/80"
                >
                  <button
                    type="button"
                    onClick={() => void handleSearch(word)}
                    className="cursor-pointer py-1 pr-1 pl-2.5 font-medium"
                  >
                    {word}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveHistoryItem(word)}
                    aria-label={`Remove ${word} from history`}
                    className="mr-1 cursor-pointer rounded-full p-0.5 text-slate-400 transition hover:bg-slate-400/30 hover:text-slate-700"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {(isLoading || wordData || errorMessage) && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <WordDefinitionCard
              isLoading={isLoading}
              wordData={wordData}
              errorMessage={errorMessage}
              audioError={audioError}
              playAudio={playAudio}
              playingAudio={playingAudioUrl !== null}
            />
          </section>
        )}

        {showEmptyState && (
          <section className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-7 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <BookOpen size={20} />
            </div>
            <h2 className="text-sm font-semibold text-slate-800">Look up any word instantly</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Highlight a word and press{' '}
              <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                {shortcutLabel}
              </kbd>
              , right-click it, or click any word in movie subtitles.
            </p>
          </section>
        )}
      </main>
    </div>
  );
};

export default ToolBarUI;
