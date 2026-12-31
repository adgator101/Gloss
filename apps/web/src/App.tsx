import { createWriteGate } from './writeGate.ts';
import { FriendNotice } from './friends/FriendNotice.tsx';
import { UserError, userMessage } from '@gloss/core/errors';
import { practiceActions } from './practiceActions.ts';
import { useStudyNavigation } from './useStudyNavigation.ts';
import { accounts } from '../../../packages/account/src/account.ts';
import { AccountControl, AccountPage } from './Account.tsx';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Import, Maximize2, Plus } from 'lucide-react';
import { MorePractice, StarterWords } from './MorePractice.tsx';
import { ProgressPage } from './Progress.tsx';
import { Topbar } from './Topbar.tsx';
import { wordKey } from './books.ts';
import { Link } from './Link.tsx';
import { go, route } from './route.ts';
import { Wordbook } from './Wordbook.tsx';
import { Today } from './Today.tsx';
import {
  learningProgress,
  computeWordStats,
  mergePractice,
  startPractice,
  type PracticeRound,
  type PracticeSession,
  focusWord,
  mergeImport,
  mergeStats,
  type SavedWord,
  type VaultData,
} from '@gloss/core';
import { readImportFile } from '@gloss/backup-ui/files';
import { DriveControl } from './DriveControl.tsx';
import {
  accessLibrary,
  practiceHistory,
  embedded,
  recordPractice,
  starterCollection,
  type Library,
} from './library.ts';
import { TodayFocus } from './Focus.tsx';
import { FocusBar, FocusRecap } from './FocusSet.tsx';
import { useWordProgress } from './useWordProgress.ts';
import { Feel } from './feel.ts';
import { Goal } from './Goal.tsx';
import { PipLevel } from '../../../packages/mascot/src/rank.ts';
import { setMuted } from './sound.ts';

import { StudioPanel, type Panel } from './StudioPanel.tsx';
import { useLibraryRefresh } from './useLibraryRefresh.ts';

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

export default function App() {
  const [library, setLibrary] = useState<Library>();
  const [now, setNow] = useState(Date.now);
  const activity = useWordProgress(library, now);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [exclusiveWrite] = useState(createWriteGate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissedUpdate, dismissUpdate] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  const summary = useMemo(() => {
    if (!library) return;
    const words = library.savedWords.filter((item) => !item.deletedAt);
    return {
      words,
      overview: computeWordStats(words, library.stats, now),
      progress: learningProgress(library.stats, now),
    };
  }, [library, now]);

  const study = useStudyNavigation(summary?.words ?? [], now, () => setNotice(''));
  const {
    page,
    target,
    active,
    focused,
    finished,
    focusSize,
    enterFocus,
    exitFocus,
    advanceFocus,
    studyWord,
    resumeFocus,
    goHome,
    selectWord,
  } = study;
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
          resumeFocus(result.savedWords);
          return;
        }
        const mode = location.hash.slice(1);
        if (embedded && (mode === 'typing' || mode === 'daily')) {
          go('today', { replace: true });
          if (!result.savedWords.some((item) => !item.deletedAt)) return;
          void practiceHistory(result)
            .then((history) => {
              if (alive)
                setPanel({
                  kind: 'practice',
                  practice: startPractice(result.savedWords, mode, history),
                });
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
  }, [resumeFocus]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const isMuted = !!library?.stats.muted;
  useEffect(() => setMuted(isMuted), [isMuted]);

  function open(next: Panel | null) {
    setError('');
    setPanel(next);
  }
  useLibraryRefresh({
    library,
    setLibrary,
    setError,
    paused: busy || !!panel,
    studying: !!target || focused,
  });
  const commitLibrary = useCallback((next: Library) => {
    setLibrary(next);
    setSaved((value) => value + 1);
    setNow(Date.now());
  }, []);

  if (!library || !summary)
    return (
      <main className="studio">{error ? <p role="alert">{error}</p> : 'Loading wordbook…'}</main>
    );

  const currentLibrary = library;
  const loadHistory = () => practiceHistory(currentLibrary);
  const { savedWords, stats } = library;
  const { words, overview, progress } = summary;
  const empty = !words.length;
  const studying = !!target && page.id === 'today';

  function updatePractice(next: Library, sessions: PracticeSession[]) {
    if (next.practiceVault) activity.updated(next.practiceVault, sessions);
    commitLibrary(next);
  }

  async function write<T extends { library: Library; sessions?: PracticeSession[] }>(
    work: () => Promise<T>,
  ): Promise<T> {
    return exclusiveWrite(async () => {
      setBusy(true);
      setError('');
      try {
        const result = await work();
        if (result.sessions) updatePractice(result.library, result.sessions);
        else commitLibrary(result.library);
        return result;
      } catch (cause) {
        if (cause instanceof UserError) throw cause;
        throw new UserError(
          userMessage(cause, 'Could not confirm this save. Reload to check your progress.'),
        );
      } finally {
        setBusy(false);
      }
    });
  }

  function savePractice(...args: Parameters<typeof recordPractice>) {
    return write(() => recordPractice(...args));
  }

  async function answerWord(
    round: PracticeRound,
    answer: string,
    item: SavedWord,
    evidence: { ms: number; hint: boolean },
  ) {
    selectWord(item);
    setNotice('');
    const result = await savePractice(round, answer, item, evidence);
    return { round: result.round, xp: result.xp };
  }

  async function save(data: VaultData, message = '') {
    const result = await write(async () => ({
      library: await accessLibrary(
        { ...currentLibrary, savedWords: data.savedWords, stats: data.stats ?? stats },
        data.practice ? mergePractice(await loadHistory(), data.practice) : undefined,
      ),
    }));
    if (message) setNotice(message);
    return result.library;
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

  const practice = practiceActions({
    library,
    words,
    now,
    progress,
    open,
    run,
    starterWords,
    selectWord,
    savePractice,
    updatePractice,
  });
  const { start, revisit, review, match } = practice;
  function toggleSound() {
    const muted = !stats.muted;
    setMuted(muted);
    void run(() => save({ savedWords, stats: { ...stats, muted, updatedAt: Date.now() } }));
  }

  function showHistory() {
    if (activity.sessions) open({ kind: 'history', history: activity.sessions });
    else void run(async () => open({ kind: 'history', history: await loadHistory() }));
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
    if (parsed.encrypted) open({ kind: 'backup', backup: { content: parsed.content } });
    else await restore({ savedWords: parsed.words }, parsed.skipped);
  }

  const edit = (editor: SavedWord) => open({ kind: 'editor', editor });
  const viewHistory = (item: SavedWord) =>
    open({ kind: 'wordHistory', wordHistory: wordKey(item), savedAt: item.savedAt });
  const addSamples = () =>
    void run(async () => {
      await starterWords('5 starter words added.');
      window.scrollTo(0, 0);
    });
  const addSuggested = (item: SavedWord) =>
    void run(() => save({ savedWords: mergeImport(savedWords, [item]).merged }, 'Word saved.'));
  const addWord = () => open({ kind: 'editor', editor: undefined });
  const importWords = () => file.current?.click();
  const dashboard = {
    progress,
    overview,
    words,
    stats,
    busy,
    start,
    editGoal: () => open({ kind: 'goal' }),
    editStreak: () => open({ kind: 'streak' }),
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
            <FocusBar position={finished.length} size={focusSize} onExit={exitFocus} busy={busy} />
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
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => open({ kind: 'export' })}
                    >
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
                  ? { last: finished.length + 1 === focusSize, advance: advanceFocus }
                  : undefined
              }
              progress={progress}
              onAnswer={answerWord}
              edit={edit}
              addSentence={(item, draft, finishedWord) =>
                open({ kind: 'sentence', sentence: [item], draft, finishedWord })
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
                addSentence={() => open({ kind: 'sentence', sentence: words })}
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
                play={practice.play}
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
              backup={() => open({ kind: 'backup', backup: 'export' })}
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

        {panel && (
          <StudioPanel
            panel={panel}
            library={library}
            {...{
              open,
              words,
              progress,
              activity,
              now,
              busy,
              error,
              run,
              save,
              restore,
              study,
              practice,
            }}
          />
        )}
      </Feel>
    </PipLevel>
  );
}
