import { accounts } from '../../../packages/account/src/account.ts';
import { RecapPrompt } from './friends/RecapPrompt.tsx';
import { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Import, LayoutGrid, Rows3, Maximize2, Plus } from 'lucide-react';
import {
  studyPlan,
  MAX_FOCUS_WORDS,
  getWordSRS,
  startPractice,
  studyDay,
  type SavedWord,
} from '@gloss/core';
import { Games, type GameActions } from './Games.tsx';
import { Goal } from './Goal.tsx';
import { LevelCard } from './Level.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { DailyPuzzle, type OpenGame } from './DailyPuzzle.tsx';
import { embedded, goalReviewWords } from './library.ts';
import type { useWordProgress } from './useWordProgress.ts';
import type { DashboardProps } from './MorePractice.tsx';
import { ReadingNook } from './ReadingNook.tsx';
import './today.css';

function NextReview({ word, now }: { word: SavedWord; now: number }) {
  const date = new Date(getWordSRS(word, now).dueAt);
  const day =
    studyDay(date.getTime()) === studyDay(now)
      ? 'today'
      : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <>
      Next review{' '}
      <time dateTime={date.toISOString()}>
        {day} at {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
      </time>
      .
    </>
  );
}

function PracticeSummary({
  plan,
  now,
  remaining,
}: {
  plan: ReturnType<typeof studyPlan>;
  now: number;
  remaining: number;
}) {
  const { next, due, fresh, practiced } = plan;
  if (!next)
    return (
      <>
        <h2>Save your first word</h2>
        <p>
          {embedded
            ? 'Select a word while you read, or add one here.'
            : 'Every word becomes a book that grows as you practice.'}
        </p>
      </>
    );
  if (due) {
    let detail = 'Goal met. Keep your memory fresh.';
    if (fresh)
      detail = `Then ${fresh.toLocaleString()} new ${fresh === 1 ? 'word' : 'words'} to learn.`;
    else if (remaining)
      detail = `${remaining} more ${remaining === 1 ? 'review' : 'reviews'} to reach your goal.`;
    return (
      <>
        <h2>
          {due.toLocaleString()} {due === 1 ? 'word' : 'words'} to recall
        </h2>
        <p>{detail}</p>
      </>
    );
  }
  if (fresh)
    return (
      <>
        <h2>
          {fresh.toLocaleString()} new {fresh === 1 ? 'word' : 'words'}
        </h2>
        <p>Learn the meaning, then try it from memory.</p>
      </>
    );
  return (
    <>
      <h2>You’re caught up</h2>
      <p>
        {practiced > 0 && `${practiced} ${practiced === 1 ? 'word' : 'words'} practiced today. `}
        <NextReview word={next} now={now} />
      </p>
    </>
  );
}

interface Props extends DashboardProps, GameActions {
  play: OpenGame;
  now: number;
  activity: ReturnType<typeof useWordProgress>;
  addWord: () => void;
  importWords: () => void;
  onPick: (word: SavedWord) => void;
  onFocus: (word: SavedWord) => void;
}

const viewKey = 'glossTodayView';
function compactView() {
  try {
    return sessionStorage.getItem(viewKey) === 'compact';
  } catch {
    return false;
  }
}

export function Today(props: Props) {
  const [compact, setCompact] = useState(compactView);
  function switchView() {
    setCompact(!compact);
    try {
      if (compact) sessionStorage.removeItem(viewKey);
      else sessionStorage.setItem(viewKey, 'compact');
    } catch {
      // Browsers with storage disabled can still switch layouts in memory.
    }
  }

  const {
    words,
    now,
    busy,
    activity,
    progress,
    stats,
    editGoal,
    addWord,
    importWords,
    onPick,
    play,
    start,
  } = props;
  const { sessions } = activity;
  const disabled = busy || !sessions;
  const day = studyDay(now);
  const intro = words.length === 1 && getWordSRS(words[0], now).status === 'new';
  const { challenge, round, plan } = useMemo(() => {
    const challenge = dailyRecall(words, sessions ?? [], now);
    const round =
      sessions && challenge.remaining.length
        ? startPractice(challenge.remaining, 'typing', sessions, now)
        : undefined;
    return { challenge, round, plan: studyPlan(words, now, intro ? [] : challenge.remaining) };
  }, [words, sessions, now, intro]);
  const { due, fresh, next, recent } = plan;
  const count = fresh + due;
  const focusSize = Math.min(count, MAX_FOCUS_WORDS);
  const extra = !count && progress.todayReviewed ? goalReviewWords(words, progress.remaining) : [];
  const date = new Date(now);

  return (
    <>
      {activity.error && <p role="alert">{activity.error}</p>}
      <div className={next ? 'today' : 'today first-visit'} data-compact={compact || undefined}>
        <section className="card hero" aria-label={next ? 'Review schedule' : 'Your first word'}>
          <div className="today-date">
            <h1>Today</h1>
            <CalendarDays aria-hidden="true" />
            <span>
              {date.toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            </span>
          </div>
          <button className="switch-view" onClick={switchView}>
            {compact ? (
              <>
                <LayoutGrid aria-hidden /> Classic view
              </>
            ) : (
              <>
                <Rows3 aria-hidden /> Compact view
              </>
            )}
          </button>
          <div className="hero-copy">
            <PracticeSummary plan={plan} now={now} remaining={progress.remaining} />
          </div>
          {!compact && <ReadingNook now={now} happy={!!next && (!count || !progress.remaining)} />}
          {next ? (
            <div className="hero-actions">
              <button className="btn primary" disabled={disabled} onClick={() => onPick(next)}>
                {count ? 'Start practice' : 'Practice early'} <ArrowRight aria-hidden="true" />
              </button>
              {focusSize > 1 && (
                <button
                  className="focus-set-link"
                  disabled={disabled}
                  onClick={() => props.onFocus(next)}
                >
                  <Maximize2 aria-hidden="true" /> Focus · {focusSize} words
                </button>
              )}
              {extra.length > 0 && (
                <button
                  className="focus-set-link"
                  disabled={disabled}
                  onClick={() => start('typing', extra)}
                >
                  Finish your goal
                </button>
              )}
            </div>
          ) : (
            <div className="hero-actions">
              <button className="btn primary" onClick={addWord} disabled={busy}>
                <Plus aria-hidden="true" /> Add word
              </button>
              <button className="btn" disabled={busy} onClick={importWords}>
                <Import aria-hidden="true" /> Import
              </button>
              <button
                className="play-starters"
                disabled={disabled}
                onClick={() => start('typing', [], true)}
              >
                Save 3 starter words and play <ArrowRight aria-hidden="true" />
              </button>
            </div>
          )}
          <Goal {...{ stats, progress, busy }} edit={editGoal} />
        </section>
        <LevelCard {...{ stats, progress, now, busy }} editStreak={props.editStreak} />
        {next && sessions && (
          <DailyPuzzle
            intro={intro}
            key={JSON.stringify([
              day,
              round?.questions[0].word,
              round?.questions[0].prompt,
              challenge.remaining.map((w) => w.savedAt),
            ])}
            board={challenge}
            round={round}
            busy={busy}
            play={play}
          />
        )}
        <Games {...props} />
      </div>
      {accounts && sessions && <RecapPrompt stats={stats} log={sessions} now={now} />}
      {next && (
        <div className="recent-words">
          {sessions && recent.length > 0 && (
            <>
              <span>Recent words</span>
              {recent.map((item) => (
                <button key={item.word} disabled={disabled} onClick={() => onPick(item)}>
                  <span className="sr-only">Practice </span>
                  {item.word}
                </button>
              ))}
            </>
          )}
          <button className="add-word" onClick={addWord} disabled={busy}>
            <Plus aria-hidden="true" /> Add word
          </button>
        </div>
      )}
    </>
  );
}
