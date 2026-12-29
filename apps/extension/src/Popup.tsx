import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Flame, Search, Settings, X } from 'lucide-react';
import {
  focusWord,
  getWordSRS,
  isDueForReview,
  learningProgress,
  type LearningStats,
  type SavedWord,
} from '@gloss/core';
import { accounts } from '../../../packages/account/src/account.ts';
import { LevelBadge } from '../../../packages/mascot/src/LevelBadge.tsx';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { PipLevel } from '../../../packages/mascot/src/rank.ts';
import { WordDefinitionCard } from './components/WordDefinitionCard';
import { openGloss, send } from './popupTools';
import { PopupSettings } from './PopupSettings';
import { isTtsAvailable, speakText, stopSpeaking } from './services/ttsService';
import { normalizeSettings, playAudioInContext, wordService } from './services/wordService';
import { getThemeTokens } from './styles/theme';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryEntry,
  DictionaryResponse,
  ExtensionSettings,
  FetchWordResponse,
  PlayAudioResponse,
} from './types/wordType';

interface Lookup {
  word: string;
  loading?: boolean;
  lookupUnconfirmed?: boolean;
  data: DictionaryResponse | null;
  error?: string;
}

const reason = (cause: unknown, fallback: string) =>
  cause instanceof Error && cause.message ? cause.message : fallback;

// One screen: look something up, or go and practice. Collecting, reviewing and
// statistics live in the app, which this opens.
export function Popup() {
  const [words, setWords] = useState<SavedWord[]>([]);
  const [stats, setStats] = useState<LearningStats>(DEFAULT_LEARNING_STATS);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [recent, setRecent] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [lookup, setLookup] = useState<Lookup>();
  const [trail, setTrail] = useState<Lookup[]>([]);
  const [page, setPage] = useState<'home' | 'settings'>('home');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [audio, setAudio] = useState<{ playing?: boolean; error?: string }>({});
  const request = useRef(0);
  const [prefersDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = settings.theme === 'auto' ? (prefersDark ? 'dark' : 'light') : settings.theme;
  const [now, setNow] = useState(Date.now);

  const load = useCallback(async () => {
    try {
      const [saved, learned, chosen, history] = await Promise.all([
        wordService.getSavedWords(),
        wordService.getLearningStats(),
        wordService.getSettings(),
        wordService.getSearchHistory(),
      ]);
      setWords(saved.filter((w) => !w.deletedAt));
      setStats(learned);
      setSettings(chosen);
      setRecent(history);
      setNow(Date.now());
    } catch (cause) {
      setError(reason(cause, 'Could not open your wordbook.'));
    }
  }, []);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (live) void load();
    });
    // Without an account, the app and the popup share this storage directly.
    const changed = (_: unknown, area: string) => {
      if (area === 'local') void load();
    };
    if (!accounts) chrome.storage.onChanged.addListener(changed);
    return () => {
      live = false;
      stopSpeaking();
      if (!accounts) chrome.storage.onChanged.removeListener(changed);
    };
  }, [load]);

  async function search(raw: string, follow = false) {
    const word = raw.trim();
    if (!word) return;
    const id = ++request.current;
    setTrail(follow && lookup ? [...trail.slice(-8), lookup] : []);
    setInput(word);
    setSaveError('');
    setAudio({});
    setLookup({ word, loading: true, data: null });
    const result = await send<FetchWordResponse>({
      action: 'fetch_word',
      text: word,
      requestId: id,
      preferredAccent: settings.preferredAccent,
    });
    if (id !== request.current) return;
    setLookup({
      word,
      data: result?.data ?? null,
      lookupUnconfirmed: result?.lookupUnconfirmed,
      error: result?.ok ? undefined : (result?.error ?? 'Could not look up this word. Try again.'),
    });
    if (accounts && result?.ok) void wordService.getSearchHistory().then(setRecent, () => {});
  }
  function close() {
    request.current++;
    setLookup(undefined);
    setTrail([]);
    setInput('');
  }
  async function toggleSave(entry: DictionaryEntry) {
    if (saving) return;
    setSaving(true);
    const id = request.current;
    setSaveError('');
    try {
      const list = bookmark
        ? await wordService.removeSavedWord(entry.word, bookmark.savedAt)
        : (
            await wordService.toggleSavedWord(entry, {
              keep: true,
              preferredAccent: settings.preferredAccent,
            })
          ).list;
      setWords(list.filter((w) => !w.deletedAt));
    } catch (cause) {
      if (id === request.current) setSaveError(reason(cause, 'Could not update your wordbook.'));
    } finally {
      setSaving(false);
    }
  }
  function speak(word: string) {
    if (!isTtsAvailable()) return setAudio({ error: 'This browser has no voice to read with.' });
    setAudio({ playing: true });
    speakText(word, {
      accent: settings.preferredAccent ?? 'any',
      onEnd: () => setAudio({}),
      onError: () => setAudio({ error: 'Could not play this word.' }),
    });
  }
  async function playUrl(url: string) {
    setAudio({ playing: true });
    let result = await send<PlayAudioResponse>({ action: 'play_audio', url });
    if (result?.error === 'offscreen_unavailable') result = await playAudioInContext(url);
    if (result?.success || result?.error === 'interrupted') setAudio({});
    else if (lookup) speak(lookup.word);
  }
  async function change(patch: Partial<ExtensionSettings>) {
    const next = normalizeSettings({ ...settings, ...patch, updatedAt: Date.now() });
    setSettings(next);
    try {
      const saved = await wordService.saveSettings(accounts ? patch : next);
      setSettings(saved);
      await send({ action: 'settings_updated', settings: saved });
    } catch (cause) {
      setSettings(settings);
      setError(reason(cause, 'Could not save this setting.'));
    }
  }

  const progress = learningProgress(stats, now);
  const entry = Array.isArray(lookup?.data) ? lookup.data[0] : undefined;
  const bookmark =
    entry && words.find((w) => w.word.toLowerCase() === entry.word.trim().toLowerCase());
  const { due, fresh, shown } = useMemo(() => {
    const isNew = (w: SavedWord) => getWordSRS(w, now).status === 'new';
    const waiting = words.filter((w) => !isNew(w) && isDueForReview(w, now));
    return {
      due: waiting.length,
      fresh: words.filter(isNew).length,
      // Printing a due word here would give away its review.
      shown: words
        .filter((w) => !waiting.includes(w))
        .sort((a, b) => b.savedAt - a.savedAt)
        .slice(0, 4),
    };
  }, [words, now]);
  const count = due || fresh;

  return (
    <PipLevel value={progress.level}>
      <div className="popup" data-theme={theme}>
        <header>
          {page === 'settings' ? (
            <>
              <button aria-label="Back" className="round" onClick={() => setPage('home')}>
                <ArrowLeft />
              </button>
              <h1>Settings</h1>
            </>
          ) : (
            <>
              <h1>Gloss</h1>
              <span className="standing">
                {progress.streak > 0 && (
                  <span title={progress.streak + '-day streak'}>
                    <Flame aria-hidden="true" />
                    {progress.streak}
                    <span className="sr-only">-day streak</span>
                  </span>
                )}
                <span title={progress.title + ', ' + progress.xp.toLocaleString() + ' XP'}>
                  <LevelBadge progress={progress} size={34} />
                  <span className="sr-only">
                    Level {progress.level}, {progress.xp} XP
                  </span>
                </span>
              </span>
              <button aria-label="Settings" className="round" onClick={() => setPage('settings')}>
                <Settings />
              </button>
            </>
          )}
        </header>
        <main>
          {error && <p role="alert">{error}</p>}
          {page === 'settings' ? (
            <PopupSettings
              settings={settings}
              change={(patch) => void change(patch)}
              clearHistory={async () => {
                await wordService.clearSearchHistory();
                setRecent([]);
              }}
            />
          ) : (
            <>
              <form
                className="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(input);
                }}
              >
                <Search aria-hidden="true" />
                <input
                  autoFocus
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Look up a word"
                  aria-label="Look up a word"
                  list="recent-lookups"
                />
                <datalist id="recent-lookups">
                  {recent.slice(0, 8).map((word) => (
                    <option key={word} value={word} />
                  ))}
                </datalist>
                {(input || lookup) && (
                  <button type="button" aria-label="Clear" onClick={close}>
                    <X />
                  </button>
                )}
              </form>
              {lookup ? (
                <section className="result" aria-label="Definition">
                  <WordDefinitionCard
                    tokens={getThemeTokens(theme)}
                    isLoading={lookup.loading}
                    wordData={lookup.data}
                    queriedWord={lookup.word}
                    errorMessage={lookup.error}
                    audioError={audio.error}
                    playingAudio={audio.playing}
                    saving={saving}
                    lookupUnconfirmed={lookup.lookupUnconfirmed}
                    saveError={saveError}
                    isSaved={!!bookmark}
                    canGoBack={trail.length > 0}
                    onGoBack={() => {
                      const last = trail.at(-1)!;
                      request.current++;
                      setLookup(last);
                      setInput(last.word);
                      setTrail(trail.slice(0, -1));
                    }}
                    onLookupWord={(word) => void search(word, true)}
                    onToggleSave={(entry) => void toggleSave(entry)}
                    playAudio={(url) => void playUrl(url)}
                    onSpeakTts={settings.ttsFallback === false ? undefined : speak}
                    preferredAccent={settings.preferredAccent}
                    fontSize={settings.fontSize}
                    synonyms={settings.showSynonymsCount}
                  />
                </section>
              ) : (
                <>
                  <section className="next" aria-label="Practice">
                    <div>
                      <h2>
                        {!words.length
                          ? 'Pick a word on any page'
                          : due
                            ? due + (due === 1 ? ' word to recall' : ' words to recall')
                            : fresh
                              ? fresh + (fresh === 1 ? ' new word' : ' new words')
                              : 'You’re caught up'}
                      </h2>
                      <p>
                        {words.length
                          ? progress.remaining
                            ? progress.todayReviewed + ' of ' + stats.dailyGoal + ' reviews today'
                            : 'Daily goal reached'
                          : 'Select it, then choose Pip.'}
                      </p>
                      {words.length > 0 && focusWord(words, now) && (
                        <button className="primary" onClick={() => openGloss('focus')}>
                          {count ? 'Start practice' : 'Practice early'}
                        </button>
                      )}
                    </div>
                    <Pip mood={words.length && !count ? 'happy' : 'ready'} />
                  </section>
                  {shown.length > 0 && (
                    <section className="recent" aria-label="Recent words">
                      <h2>Recent words</h2>
                      {shown.map((item) => (
                        <button key={item.word} onClick={() => void search(item.word)}>
                          <strong>{item.word}</strong>
                          <span>{item.definition}</span>
                        </button>
                      ))}
                    </section>
                  )}
                  <button className="open" title="Open Gloss" onClick={() => openGloss()}>
                    Open Gloss <ArrowUpRight aria-hidden="true" />
                  </button>
                </>
              )}
            </>
          )}
        </main>
      </div>
    </PipLevel>
  );
}
