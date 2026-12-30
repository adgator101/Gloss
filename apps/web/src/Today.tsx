import { useState } from 'react';
import { ArrowRight, Import, Plus } from 'lucide-react';
import {
  focusWord,
  getWordSRS,
  startPractice,
  studyDay,
  type PracticeRound,
  type SavedWord,
} from '@gloss/core';
import { Games, type GameActions } from './Games.tsx';
import { Goal } from './Goal.tsx';
import { LevelCard } from './Level.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { RecallField, Stars } from './Recall.tsx';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { embedded, goalReviewWords } from './library.ts';
import type { useWordProgress } from './useWordProgress.ts';
import type { DashboardProps } from './MorePractice.tsx';
import { FlatBook } from './Shelf.tsx';
import { isDue } from './books.ts';
import './today.css';

type OpenGame = (
  round: PracticeRound,
  stars: { earned: number; goal: number },
  guess: string,
) => void;
function Puzzle({
  board,
  round,
  busy,
  play,
  intro,
}: {
  intro: boolean;
  board: ReturnType<typeof dailyRecall>;
  round?: PracticeRound;
  busy: boolean;
  play: OpenGame;
}) {
  const [guess, setGuess] = useState('');
  const { earned, goal } = board;
  const first = round?.questions[0];
  return (
    <section className="card puzzle" aria-label="Daily recall">
      <div className="puzzle-title">
        <h2>Daily recall</h2>
        <Stars earned={earned} goal={goal} />
      </div>
      {round && first ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy)
              play(
                { ...round, session: { ...round.session, startedAt: Date.now() } },
                { earned, goal },
                guess.trim(),
              );
          }}
        >
          <p className="puzzle-clue">
            {intro ? 'Can you type your new word from memory?' : first.prompt}
          </p>
          <div className="puzzle-row">
            {!intro && (
              <RecallField
                compact
                expected={first.answer}
                label="Daily guess"
                value={guess}
                update={setGuess}
                disabled={busy}
              />
            )}
            <button type="submit" className="btn" disabled={busy}>
              {guess.trim() ? 'Check answer' : earned ? 'Continue recall' : 'Play now'}
            </button>
          </div>
        </form>
      ) : (
        <div className="all-stars">
          <Pip mood="happy" />
          <p>
            {goal === 1 ? 'Word recalled!' : 'All ' + goal + ' recalled!'} Come back tomorrow for
            new clues.
          </p>
        </div>
      )}
    </section>
  );
}

// One small pile instead of the whole collection. Books with their pages out
// are waiting to be recalled, so their words never reach the page.
function Pile({ due, others, happy }: { due: number; others: SavedWord[]; happy: boolean }) {
  const waiting = Math.min(3, due);
  return (
    <div className="pile" aria-hidden="true">
      <Pip mood={happy ? 'happy' : 'ready'} />
      {Array.from({ length: waiting }, (_, i) => (
        <span key={i} className="flat-pages" />
      ))}
      {others.slice(0, 4 - waiting).map((item) => (
        <FlatBook key={item.word} item={item} />
      ))}
    </div>
  );
}

interface Props extends DashboardProps, GameActions {
  play: OpenGame;
  now: number;
  activity: ReturnType<typeof useWordProgress>;
  addWord: () => void;
  importWords: () => void;
  onPick: (word: SavedWord) => void;
}

export function Today(props: Props) {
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
  const next = focusWord(words, now);
  const disabled = busy || !activity.sessions;
  const heading = (
    <p className="today-date">
      <span role="heading" aria-level={1}>
        Today
      </span>{' '}
      {new Date(now).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      })}
    </p>
  );
  const goal = <Goal {...{ stats, progress, busy }} edit={editGoal} />;
  const level = <LevelCard {...{ stats, progress, now, busy }} editStreak={props.editStreak} />;
  if (!next)
    return (
      <div className="today first-visit">
        <section className="card hero" aria-label="Your first word">
          <div className="hero-copy">
            {heading}
            <h2>Save your first word</h2>
            <p>
              {embedded
                ? 'Pick one while you read, or add it here. Every word becomes a book that grows as you practice.'
                : 'Every word becomes a book that grows as you practice.'}
            </p>
            <div className="hero-actions">
              <button className="btn primary" onClick={addWord} disabled={busy}>
                <Plus />
                Add word
              </button>
              <button className="btn" disabled={busy} onClick={importWords}>
                <Import />
                Import
              </button>
            </div>
            <button
              className="play-starters"
              disabled={disabled}
              onClick={() => start('typing', [], true)}
            >
              Save 3 starter words and play <ArrowRight />
            </button>
            {goal}
          </div>
          <Pile due={0} others={[]} happy={false} />
        </section>
        {level}
        <Games {...props} />
      </div>
    );

  const fresh = words
    .filter((w) => getWordSRS(w, now).status === 'new')
    .sort((a, b) => b.savedAt - a.savedAt);
  const due = words.filter((w) => isDue(w, now)).length;
  const count = fresh.length + due;
  const today = studyDay(now);
  const latest = (w: SavedWord) => w.srs?.lastReviewedAt ?? w.savedAt;
  const settled = words
    .filter((w) => w.srs?.lastReviewedAt && w.srs.dueAt > now)
    .sort((a, b) => latest(b) - latest(a));
  const practiced = settled.filter((w) => studyDay(latest(w)) === today).length;
  const challenge = dailyRecall(words, activity.sessions ?? [], now);
  const round =
    activity.sessions && challenge.remaining.length
      ? startPractice(challenge.remaining, 'typing', activity.sessions, now)
      : undefined;
  // Never surface due words or the daily clue's answer.
  // Keep a new capture reachable even when the rest of the library is tiny.
  const intro = words.length === 1 && fresh.length === 1;
  const clue = intro ? undefined : round?.questions[0].word;
  const hidden = new Set(intro ? [] : challenge.remaining);
  let recent = [...fresh, ...settled].filter((w) => !hidden.has(w));
  // With nothing else to show, a word is safe unless it is the open clue.
  if (!recent.length) recent = [...fresh, ...settled].filter((w) => w.word !== clue).slice(0, 1);
  const extra = !count && progress.todayReviewed ? goalReviewWords(words, progress.remaining) : [];
  const date = new Date(getWordSRS(next, now).dueAt);
  return (
    <>
      {activity.error && <p role="alert">{activity.error}</p>}
      <div className="today">
        <section className="card hero" aria-label="Review schedule">
          <div className="hero-copy">
            {heading}
            <h2>
              {due
                ? due + (due === 1 ? ' word to recall' : ' words to recall')
                : count
                  ? count + (count === 1 ? ' new word' : ' new words')
                  : 'You’re caught up'}
            </h2>
            <p>
              {due ? (
                fresh.length ? (
                  'Then ' + fresh.length + (fresh.length === 1 ? ' new word.' : ' new words.')
                ) : (
                  'Before they fade.'
                )
              ) : count ? (
                'Learn ' + (count === 1 ? 'it' : 'them') + ' today, recall tomorrow.'
              ) : (
                <>
                  {practiced > 0 &&
                    practiced + (practiced === 1 ? ' word' : ' words') + ' practiced today. '}
                  Next review{' '}
                  <time dateTime={date.toISOString()}>
                    {studyDay(date.getTime()) === today
                      ? 'today'
                      : date.toLocaleDateString(undefined, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                    at {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </time>
                  .
                </>
              )}
            </p>
            <div className="hero-actions">
              <button className="btn primary" disabled={disabled} onClick={() => onPick(next)}>
                {count ? 'Start practice' : 'Practice early'}
                <ArrowRight />
              </button>
              {extra.length > 0 && (
                <button className="btn" disabled={disabled} onClick={() => start('typing', extra)}>
                  Finish your goal
                </button>
              )}
            </div>
            {goal}
          </div>
          <Pile due={due} others={recent} happy={!progress.remaining} />
        </section>
        {level}
        {activity.sessions && (
          <Puzzle
            intro={intro}
            key={JSON.stringify([
              today,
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
      <p className="recent-words">
        {recent.length > 0 && (
          <>
            <span>Recent words</span>
            {recent.slice(0, 4).map((item) => (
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
      </p>
    </>
  );
}
