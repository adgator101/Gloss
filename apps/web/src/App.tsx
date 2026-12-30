import { FriendNotice } from './friends/FriendNotice.tsx';
import { UserError, userMessage } from '@gloss/core/errors';
import { StreakPicker } from './Medals.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { accounts, readAccount } from '../../../packages/account/src/account.ts';
import { AccountControl, AccountPage } from './Account.tsx';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Import, LockKeyhole, Maximize2, Plus } from 'lucide-react';
import { MorePractice, StarterWords } from './MorePractice.tsx';
import { ProgressPage } from './Progress.tsx';
import { Topbar } from './Topbar.tsx';
import { pages } from './books.ts';
import { Link } from './Link.tsx';
import { go, onNavigate, route } from './route.ts';
import { Wordbook } from './Wordbook.tsx';
import { WordHistory } from './WordHistory.tsx';
import { Today } from './Today.tsx';
import {
  changeDailyGoal,
  changeStreakTarget,
  learningProgress,
  computeWordStats,
  mergePractice,
  startMatch,
  startPractice,
  startRevisit,
  type RevisitRow,
  type PracticeRound,
  type PracticeSession,
  type XpLine,
  exportSavedWords,
  focusSet,
  focusWord,
  getDueWords,
  mergeImport,
  mergeStats,
  type ExportFormat,
  type SavedWord,
  type VaultData,
} from '@gloss/core';
import { BackupDialog, type BackupAction } from '@gloss/backup-ui';
import { downloadFile, readImportFile } from '@gloss/backup-ui/files';
import { DriveControl } from './DriveControl.tsx';
import {
  accessLibrary,
  practiceHistory,
  accountLibrary,
  embedded,
  recordPractice,
  starterCollection,
  type Library,
} from './library.ts';
import { TodayFocus } from './Focus.tsx';
import { FocusBar, FocusRecap, type FocusSlot } from './FocusSet.tsx';
import { useWordProgress } from './useWordProgress.ts';
import { Practice, PracticeHistory } from './Practice.tsx';
import { Cards } from './Cards.tsx';
import { Match } from './Match.tsx';
import { Feel } from './feel.ts';
import { Goal } from './Goal.tsx';
import { PipLevel } from '../../../packages/mascot/src/rank.ts';
import { setMuted } from './sound.ts';
import { GoalPicker, Modal, SentenceSetup, WordEditor } from './Dialogs.tsx';

const Friends = lazy(async () => {
  try {
    return { default: (await import('./friends/Friends.tsx')).Friends };
  } catch {
    return {
      default: function FriendsUnavailable() {
        return (
          <div role="alert">
            Friends couldn’t load. Check your connection and reload Gloss.{' '}
            <button className="link-btn" onClick={() => location.reload()}>
              Reload Gloss
            </button>
          </div>
        );
      },
    };
  }
});

type Panel =
  | { editor: SavedWord | undefined }
  | { queue: SavedWord[]; id: number }
  | { match: PracticeRound }
  | {
      practice: PracticeRound;
      targeted?: true;
      challenge?: { earned: number; goal: number };
      initialGuess?: string;
      startingProgress?: ReturnType<typeof learningProgress>;
      initialGains?: XpLine[];
    }
  | { history: PracticeSession[] }
  | { wordHistory: string; savedAt: number }
  | { backup: BackupAction }
  | 'goal'
  | 'streak'
  | { sentence: SavedWord[]; draft?: string; finishedWord?: PracticeSession }
  | 'export'
  | null;
const wordKey = (item: SavedWord) => item.word.trim().toLowerCase();

function planFocus(words: SavedWord[], first: SavedWord, now: number): FocusSlot[] {
  return focusSet(words, first, now).map(({ word, savedAt }) => ({ word, savedAt }));
}

const currentPage = () => {
  const id = route();
  if (accounts && (id === 'account' || id === 'link'))
    return { id: 'account', title: 'Account' } as const;
  return pages.find((page) => page.id === id) ?? pages[0];
};

export default function App() {
  const [page, setPage] = useState(currentPage);
  const [library, setLibrary] = useState<Library>();
  const [selectedWord, setSelectedWord] = useState<string>();
  const [focusSlots, setFocusSlots] = useState<FocusSlot[]>([]);
  const [now, setNow] = useState(Date.now);
  const activity = useWordProgress(library, now);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissedUpdate, dismissUpdate] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const navigate = () => {
      setPage(currentPage());
      if (route() !== 'practice') {
        setSelectedWord(undefined);
        setFocusSlots([]);
      }
      window.scrollTo(0, 0);
    };
    return onNavigate(navigate);
  }, []);

  useEffect(() => {
    let alive = true;
    accessLibrary()
      .then((result) => {
        if (!alive) return;
        setLibrary(result);
        // A reload opens the queue, never a different word behind a stale exercise URL.
        if (route() === 'practice') go('today', { replace: true });
        if (route() === 'focus') {
          go('today', { replace: true });
          const now = Date.now();
          const first = focusWord(result.savedWords, now);
          if (first) setFocusSlots(planFocus(result.savedWords, first, now));
          return;
        }
        const mode = location.hash.slice(1);
        if (embedded && (mode === 'typing' || mode === 'daily')) {
          go('today', { replace: true });
          if (!result.savedWords.some((item) => !item.deletedAt)) return;
          void practiceHistory(result)
            .then((history) => {
              if (alive) setPanel({ practice: startPractice(result.savedWords, mode, history) });
            })
            .catch((error) => {
              if (alive) setError(userMessage(error, 'Could not start practice.'));
            });
        }
      })
      .catch((cause) => {
        if (alive) setError(userMessage(cause, 'Could not open your wordbook. Try again.'));
      });
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (accounts || !embedded || panel || busy) return;
    let alive = true;
    const refresh = () =>
      void accessLibrary()
        .then((next) => {
          if (alive) setLibrary(next);
        })
        .catch(() => {
          if (alive) setError('Could not reload extension words.');
        });
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (
        area === 'local' &&
        (changes.savedWords ||
          changes.glossLearningStats ||
          changes.glossPracticeVault ||
          changes.settings)
      )
        refresh();
    };
    chrome.storage.onChanged.addListener(changed);
    refresh();
    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [panel, busy]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const isMuted = !!library?.stats.muted;
  useEffect(() => setMuted(isMuted), [isMuted]);

  function open(next: Panel) {
    setError('');
    setPanel(next);
  }
  useEffect(() => {
    const snapshot = library?.account;
    if (!accounts || !snapshot || busy || panel || selectedWord || focusSlots.length) return;
    let live = true;
    async function refresh() {
      if (!live || document.visibilityState !== 'visible' || !snapshot) return;
      try {
        const latest = await readAccount();
        if (!live || latest.version <= snapshot.version) return;
        const next = accountLibrary(latest);
        if (live) setLibrary(next);
      } catch {
        if (live) setError('Unable to refresh your wordbook. Reconnect and reload.');
      }
    }
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'session' && 'glossAccountRevision' in changes) refresh();
    };
    window.addEventListener('focus', refresh);
    if (embedded) chrome.storage.onChanged.addListener(changed);
    const timer = setInterval(refresh, 30_000);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      if (embedded) chrome.storage.onChanged.removeListener(changed);
    };
  }, [library, busy, panel, selectedWord, focusSlots]);
  const summary = useMemo(() => {
    if (!library) return;
    const words = library.savedWords.filter((item) => !item.deletedAt);
    return {
      words,
      overview: computeWordStats(words, library.stats, now),
      progress: learningProgress(library.stats, now),
    };
  }, [library, now]);
  if (!library || !summary)
    return (
      <main className="studio">{error ? <p role="alert">{error}</p> : 'Loading wordbook…'}</main>
    );

  const currentLibrary = library;
  const loadHistory = () => practiceHistory(currentLibrary);
  const { savedWords, stats, practiceVault } = library;
  const { words, overview, progress } = summary;
  const empty = !words.length;
  // Store only identities and completed outcomes for this view. Always read
  // the actual word and its schedule from the current library.
  const inSet = focusSlots.flatMap((slot) => {
    const item = words.find((w) => w.word === slot.word && w.savedAt === slot.savedAt);
    return item ? [{ item, attempts: slot.attempts }] : [];
  });
  const finished = inSet.flatMap(({ item, attempts }) => (attempts ? [{ item, attempts }] : []));
  const active = inSet.find((row) => !row.attempts)?.item;
  const focused = inSet.length > 0;
  const target = active ?? words.find((w) => wordKey(w) === selectedWord);
  const studying = !!target && page.id === 'today';
  const modal = { onClose: () => open(null), busy, error };

  function enterFocus(first: SavedWord) {
    setFocusSlots(planFocus(words, first, now));
    setNotice('');
    window.scrollTo(0, 0);
  }

  function exitFocus() {
    setSelectedWord(active ? wordKey(active) : undefined);
    if (!active && route() === 'practice') go('today', { replace: true });
    setFocusSlots([]);
    window.scrollTo(0, 0);
  }

  function advanceFocus(session: PracticeSession) {
    if (!active || !session.completedAt) return;
    setFocusSlots((slots) =>
      slots.map((slot) =>
        slot.word === active.word && slot.savedAt === active.savedAt
          ? { ...slot, attempts: session.attempts }
          : slot,
      ),
    );
    setSelectedWord(undefined);
    window.scrollTo(0, 0);
  }

  function studyWord(item: SavedWord) {
    go('practice');
    setSelectedWord(wordKey(item));
    setNotice('');
    window.scrollTo(0, 0);
  }

  function updatePractice(next: Library, sessions: PracticeSession[]) {
    if (next.practiceVault) activity.updated(next.practiceVault, sessions);
    setLibrary(next);
    setSaved((value) => value + 1);
    setNow(Date.now());
  }

  async function answerWord(
    round: PracticeRound,
    answer: string,
    item: SavedWord,
    evidence: { ms: number; hint: boolean },
  ) {
    setSelectedWord(wordKey(item));
    setNotice('');
    setBusy(true);
    try {
      const result = await recordPractice(round, answer, item, evidence);
      updatePractice(result.library, result.sessions);
      return { round: result.round, xp: result.xp };
    } finally {
      setBusy(false);
    }
  }

  async function save(data: VaultData, message = '') {
    setBusy(true);
    setError('');
    try {
      const result = await accessLibrary(
        { ...currentLibrary, savedWords: data.savedWords, stats: data.stats ?? stats },
        data.practice ? mergePractice(await loadHistory(), data.practice) : undefined,
      );
      setLibrary(result);
      setSaved((value) => value + 1);
      setNow(Date.now());
      if (message) setNotice(message);
      return result;
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      return true;
    } catch (cause) {
      setError(userMessage(cause, 'Unable to save these changes.'));
      return false;
    }
  }

  async function starterWords(message = '', limit = 5) {
    const starter = starterCollection().slice(0, limit);
    const next = await save({ savedWords: mergeImport(savedWords, starter).merged }, message);
    return next.savedWords.filter((item) => !item.deletedAt);
  }

  function start(mode: PracticeSession['mode'], pool = words, challenge = false) {
    void run(async () => {
      const sessions = await loadHistory();
      const collection = pool.length ? pool : await starterWords('', challenge ? 3 : 5);
      setSelectedWord(undefined);
      const board = challenge
        ? dailyRecall(words.length ? words : collection, sessions, Date.now())
        : undefined;
      open({
        practice: startPractice(board?.remaining ?? collection, mode, sessions),
        challenge: board ? { earned: board.earned, goal: board.goal } : undefined,
      });
    });
  }

  function revisit(rows: RevisitRow[]) {
    void run(async () => {
      const practice = startRevisit(rows, words);
      setSelectedWord(undefined);
      open({ practice, targeted: true });
    });
  }

  function review() {
    void run(async () => {
      const collection = empty ? await starterWords() : words;
      const due = getDueWords(collection, now);
      open({ queue: (due.length ? due : collection).slice(0, 10), id: Date.now() });
    });
  }

  function match() {
    void run(async () => {
      const collection = empty ? await starterWords() : words;
      open({ match: startMatch(collection) });
    });
  }

  function toggleSound() {
    const muted = !stats.muted;
    setMuted(muted);
    void run(() => save({ savedWords, stats: { ...stats, muted, updatedAt: Date.now() } }));
  }

  function showHistory() {
    if (activity.sessions) open({ history: activity.sessions });
    else void run(async () => open({ history: await loadHistory() }));
  }

  async function restore(data: VaultData, skipped = 0) {
    const result = mergeImport(savedWords, data.savedWords);
    await save(
      {
        savedWords: result.merged,
        stats: data.stats ? mergeStats(stats, data.stats) : stats,
        practice: data.practice,
      },
      `${result.added} added · ${result.updated} updated${skipped ? ' · ' + skipped + ' skipped' : ''}`,
    );
  }

  async function importFile(selected: File) {
    setError('');
    const parsed = await readImportFile(selected);
    if (parsed.encrypted) open({ backup: { content: parsed.content } });
    else await restore({ savedWords: parsed.words }, parsed.skipped);
  }

  function exportFile(format: ExportFormat) {
    const output = exportSavedWords(words, format);
    downloadFile('gloss-wordbook.' + output.extension, output.content, output.mimeType);
    open(null);
  }

  const edit = (editor: SavedWord) => open({ editor });
  const viewHistory = (item: SavedWord) =>
    open({ wordHistory: wordKey(item), savedAt: item.savedAt });
  const addSamples = () =>
    void run(async () => {
      await starterWords('5 starter words added.');
      window.scrollTo(0, 0);
    });
  const addSuggested = (item: SavedWord) =>
    void run(() => save({ savedWords: mergeImport(savedWords, [item]).merged }, 'Word saved.'));
  const addWord = () => open({ editor: undefined });
  const importWords = () => file.current?.click();
  const goHome = () => {
    setSelectedWord(undefined);
    window.scrollTo(0, 0);
  };
  const dashboard = {
    progress,
    overview,
    words,
    stats,
    busy,
    start,
    editGoal: () => open('goal'),
    editStreak: () => open('streak'),
  };

  const today = page.id === 'today' && !studying && !focused;

  return (
    <PipLevel value={progress.level}>
      <Feel value={{ muted: !!stats.muted, toggle: toggleSound }}>
        <Topbar
          editStreak={dashboard.editStreak}
          page={page.id}
          hidden={focused}
          {...{ stats, progress, busy, goHome, showHistory }}
        >
          {accounts ? (
            <AccountControl
              active={page.id === 'account'}
              name={library.account?.data.displayName}
              busy={busy || !!panel}
            />
          ) : (
            <DriveControl paused={!!panel || busy} saved={saved} onChange={setLibrary} />
          )}
        </Topbar>

        <main className={'studio' + (focused ? ' focus-view' : '') + (studying ? ' studying' : '')}>
          <input
            ref={file}
            type="file"
            hidden
            accept=".json,.csv,application/json,text/csv"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = '';
              if (selected) void run(() => importFile(selected));
            }}
          />
          {focused ? (
            <FocusBar
              position={finished.length}
              size={inSet.length}
              onExit={exitFocus}
              busy={busy}
            />
          ) : studying ? (
            <div className="lesson-bar">
              <Link className="link-btn" to="today" onClick={goHome}>
                <ArrowLeft /> Today
              </Link>
              <h1 className="sr-only">Practice</h1>
              <Goal {...{ stats, progress, busy }} short />
              <button
                className="link-btn"
                disabled={busy || !activity.sessions}
                title="Practice up to three words in full screen"
                onClick={() => enterFocus(target)}
              >
                <Maximize2 /> Focus
              </button>
            </div>
          ) : today || (page.id === 'friends' && library.account) ? null : (
            <div className="page-heading">
              <div>
                <h1>{page.title}</h1>
                {page.id === 'wordbook' && (
                  <span>
                    {overview.total + ' saved ' + (overview.total === 1 ? 'word' : 'words')}
                  </span>
                )}
              </div>
              {page.id === 'wordbook' && (
                <div className="actions">
                  {!empty && (
                    <button className="btn" disabled={busy} onClick={() => open('export')}>
                      <Download />
                      Export
                    </button>
                  )}
                  <button className="btn" disabled={busy} onClick={importWords}>
                    <Import />
                    Import
                  </button>
                  <button className="btn primary" disabled={busy} onClick={addWord}>
                    <Plus />
                    Add word
                  </button>
                </div>
              )}
            </div>
          )}
          {!panel && error && <p role="alert">{error}</p>}
          {notice && (
            <p className="toast" role="status">
              {notice}
            </p>
          )}
          {focused && !active ? (
            <FocusRecap
              finished={finished}
              next={focusWord(words, now, new Set(finished.map((row) => wordKey(row.item))))}
              onContinue={enterFocus}
              onExit={exitFocus}
            />
          ) : studying ? (
            <TodayFocus
              key={JSON.stringify([
                target?.word,
                target?.savedAt,
                target?.definition,
                target?.contextSentence,
                target?.example,
              ])}
              word={target}
              words={words}
              now={now}
              busy={busy}
              activity={activity}
              focus={
                focused
                  ? { last: finished.length + 1 === inSet.length, advance: advanceFocus }
                  : undefined
              }
              progress={progress}
              onAnswer={answerWord}
              edit={edit}
              addSentence={(item, draft, finishedWord) =>
                open({ sentence: [item], draft, finishedWord })
              }
              onPick={studyWord}
            />
          ) : page.id === 'today' ? (
            <>
              {library.account && (
                <FriendNotice
                  owner={library.account.ownerId}
                  dismissed={dismissedUpdate}
                  dismiss={dismissUpdate}
                />
              )}
              <Today
                addSentence={() => open({ sentence: words })}
                review={review}
                match={match}
                {...dashboard}
                now={now}
                activity={activity}
                onPick={studyWord}
                onFocus={(item) => {
                  go('practice');
                  enterFocus(item);
                }}
                addWord={addWord}
                importWords={importWords}
                play={(round, challenge, guess) =>
                  void run(async () => {
                    if (!guess) {
                      open({ practice: round, challenge });
                      return;
                    }
                    setBusy(true);
                    try {
                      const result = await recordPractice(
                        round,
                        guess,
                        words.find((w) => w.word === round.questions[0].word),
                      );
                      updatePractice(result.library, result.sessions);
                      open({
                        practice: result.round,
                        challenge,
                        initialGuess: guess,
                        initialGains: result.xp,
                        startingProgress: progress,
                      });
                    } finally {
                      setBusy(false);
                    }
                  })
                }
              />
              <div>
                <MorePractice
                  {...dashboard}
                  unavailable={!!activity.error}
                  saveStarter={() =>
                    void run(async () => {
                      const item = starterCollection()[0];
                      await save({ savedWords: mergeImport(savedWords, [item]).merged });
                      studyWord(item);
                    })
                  }
                  addSamples={addSamples}
                />
              </div>
            </>
          ) : page.id === 'friends' && library.account ? (
            <Suspense fallback={<p role="status">Loading friends…</p>}>
              <Friends
                key={library.account.ownerId}
                owner={library.account.ownerId}
                displayName={library.account.data.displayName}
                stats={stats}
                progress={progress}
                log={activity.sessions ?? library.account.data.practice ?? []}
                now={now}
              />
            </Suspense>
          ) : page.id === 'account' ? (
            <AccountPage
              library={library}
              onChange={setLibrary}
              pending={busy}
              setPending={setBusy}
              progress={progress}
              count={words.length}
              backup={() => open({ backup: 'export' })}
              restore={importWords}
              editGoal={dashboard.editGoal}
            />
          ) : page.id === 'progress' ? (
            <ProgressPage
              {...dashboard}
              activity={activity}
              onRevisit={revisit}
              onPick={studyWord}
              onHistory={viewHistory}
              now={now}
            />
          ) : empty ? (
            <>
              <div className="empty-book">
                <img src="./books.svg" alt="" width="180" height="134" />
                <div>
                  <h2>Build your wordbook</h2>
                  <p>
                    {embedded
                      ? 'Words you save while reading appear here automatically.'
                      : 'Add your own word or import a backup from the Gloss extension.'}{' '}
                    You can also start with the five words below.
                  </p>
                </div>
              </div>
              <StarterWords addSamples={addSamples} busy={busy} />
            </>
          ) : (
            <Wordbook
              words={words}
              now={now}
              overview={overview}
              activity={activity}
              onPick={studyWord}
              onOpen={viewHistory}
              busy={busy}
              add={addSuggested}
            />
          )}
          {!focused && page.id === 'wordbook' && (
            <p className="footnote">
              {accounts
                ? 'Saved to your encrypted Gloss account.'
                : embedded
                  ? 'Shared with the Gloss extension in this browser.'
                  : 'Saved in this browser. Keep a backup before clearing site data.'}
            </p>
          )}
        </main>

        {panel === 'streak' ? (
          <StreakPicker
            {...modal}
            progress={progress}
            save={(days) =>
              void run(async () => {
                await save(
                  { savedWords, stats: changeStreakTarget(stats, days) },
                  days + '-day challenge saved.',
                );
                open(null);
              })
            }
          />
        ) : panel === 'goal' ? (
          <GoalPicker
            {...modal}
            reviews={progress.todayReviewed}
            current={stats.dailyGoal}
            save={(dailyGoal) =>
              void run(async () => {
                await save(
                  { savedWords, stats: changeDailyGoal(stats, dailyGoal) },
                  'Daily goal updated.',
                );
                open(null);
              })
            }
          />
        ) : panel && typeof panel === 'object' && 'sentence' in panel ? (
          <SentenceSetup
            {...modal}
            words={panel.sentence}
            draft={panel.draft}
            onSave={(item) =>
              void run(async () => {
                const sessions = await loadHistory();
                const practice = startPractice([item], 'builder', sessions);
                await save({
                  savedWords: savedWords.map((word) =>
                    wordKey(word) === wordKey(item) ? item : word,
                  ),
                });
                if (panel.finishedWord) advanceFocus(panel.finishedWord);
                open({ practice });
              })
            }
          />
        ) : panel === 'export' ? (
          <Modal title="Export wordbook" onClose={modal.onClose}>
            <div className="export-options">
              <button className="btn primary" onClick={() => open({ backup: 'export' })}>
                <LockKeyhole />
                Encrypted backup
              </button>
              <p>These file formats are unencrypted.</p>
              <button className="btn" onClick={() => exportFile('json')}>
                JSON backup
              </button>
              <button className="btn" onClick={() => exportFile('csv')}>
                CSV spreadsheet
              </button>
              <button className="btn" onClick={() => exportFile('anki-tsv')}>
                Anki TSV
              </button>
            </div>
          </Modal>
        ) : (
          panel &&
          ('backup' in panel ? (
            <BackupDialog
              action={panel.backup}
              data={async () => ({
                savedWords: words,
                stats,
                ...(currentLibrary.account || practiceVault
                  ? { practice: await loadHistory() }
                  : {}),
              })}
              onRestore={restore}
              onClose={modal.onClose}
              notice={
                accounts
                  ? 'This file is separate from your account. Keep the backup passphrase safe.'
                  : 'Local words stay readable in this browser. Drive encryption is managed separately.'
              }
            />
          ) : 'practice' in panel ? (
            <Practice
              key={panel.practice.session.id}
              initial={panel.practice}
              targeted={panel.targeted}
              challenge={panel.challenge}
              initialGuess={panel.initialGuess}
              initialGains={panel.initialGains}
              startingProgress={panel.startingProgress}
              revisit={activity.revisit}
              onRevisit={revisit}
              progress={progress}
              words={words}
              startError={error}
              onClose={modal.onClose}
              start={start}
              onUpdate={updatePractice}
            />
          ) : 'wordHistory' in panel ? (
            <WordHistory
              onRevisit={revisit}
              onEdit={edit}
              addSentence={(item) => open({ sentence: [item] })}
              item={words.find(
                (w) => wordKey(w) === panel.wordHistory && w.savedAt === panel.savedAt,
              )}
              activity={activity}
              now={now}
              onClose={modal.onClose}
              onPick={(item) => {
                open(null);
                studyWord(item);
              }}
            />
          ) : 'history' in panel ? (
            <PracticeHistory
              sessions={panel.history}
              revisit={activity.revisit}
              onClose={modal.onClose}
              onRevisit={revisit}
              error={error}
            />
          ) : 'queue' in panel ? (
            <Cards
              key={panel.id}
              queue={panel.queue}
              words={words}
              progress={progress}
              onClose={modal.onClose}
              onUpdate={updatePractice}
              again={review}
            />
          ) : 'match' in panel ? (
            <Match
              key={panel.match.session.id}
              round={panel.match}
              words={words}
              progress={progress}
              best={activity.records.match?.ms}
              onClose={modal.onClose}
              onUpdate={updatePractice}
              again={match}
            />
          ) : (
            <WordEditor
              {...modal}
              item={panel.editor}
              onSave={(item, remove) =>
                void run(async () => {
                  if (
                    !panel.editor &&
                    words.some((existing) => wordKey(existing) === wordKey(item))
                  ) {
                    throw new UserError('Already in your wordbook. Select the word to edit it.');
                  }
                  const stamp = Date.now();
                  const next = panel.editor
                    ? savedWords.map((word) =>
                        wordKey(word) !== wordKey(item)
                          ? word
                          : remove
                            ? {
                                word: item.word,
                                savedAt: item.savedAt,
                                phonetic: null,
                                partOfSpeech: '',
                                definition: 'Removed',
                                deletedAt: stamp,
                                updatedAt: stamp,
                              }
                            : item,
                      )
                    : mergeImport(savedWords, [item]).merged;
                  await save({ savedWords: next }, remove ? 'Word removed.' : 'Word saved.');

                  if (remove && selectedWord === wordKey(item)) setSelectedWord(undefined);
                  open(null);
                })
              }
            />
          ))
        )}
      </Feel>
    </PipLevel>
  );
}
