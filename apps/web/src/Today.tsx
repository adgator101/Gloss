import { useState, type CSSProperties } from 'react';
import { ArrowRight, Import, Plus } from 'lucide-react';
import {
  focusWord,
  describeInterval,
  getWordSRS,
  practiceKey,
  startPractice,
  studyDay,
  type PracticeRound,
  type SavedWord,
} from '@gloss/core';
import { Games, type GameActions } from './Games.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { Pip, RecallField, Stars } from './Recall.tsx';
import { embedded, goalReviewWords } from './library.ts';
import type { useWordProgress } from './useWordProgress.ts';
import type { DashboardProps } from './MorePractice.tsx';
import { Sentence } from './Focus.tsx';
import { Book, Shelf } from './Shelf.tsx';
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
    <section className="puzzle" aria-label="Daily recall">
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

// A library card. Every day with a lookup or review gets a date stamp.
function WeekCard({
  progress,
  stats,
  editGoal,
}: Pick<DashboardProps, 'progress' | 'stats' | 'editGoal'>) {
  const { week, streak, remaining, todayReviewed } = progress;
  const counted = week.some((d) => d.active && d.today);
  return (
    <section className="week-card" aria-label="This week">
      <div className="week-title">
        <h2>This week</h2>
        <a href="#progress">{week.filter((d) => d.active).length} of 7 days</a>
      </div>
      <ol>
        {week.map(({ day, today, active, reviews }) => {
          const date = new Date(day + 'T12:00:00');
          return (
            <li
              key={day}
              aria-current={today ? 'date' : undefined}
              aria-label={
                date.toLocaleDateString(undefined, { weekday: 'long' }) +
                (active ? ', active, ' : ', ') +
                reviews +
                ' reviews'
              }
            >
              <span>{date.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
              <b className={active ? 'stamp' : ''}>{date.getDate()}</b>
            </li>
          );
        })}
      </ol>
      <p>
        {!remaining
          ? 'Goal reached. Everything from here is extra.'
          : counted
            ? 'Today counts. Come back tomorrow for day ' + (streak + 1) + '.'
            : streak
              ? 'Review one word to keep your ' + streak + '-day streak.'
              : 'Review one word to start a streak.'}
      </p>
      <div className="goal-line">
        <p>
          {remaining
            ? remaining + (remaining === 1 ? ' review' : ' reviews') + ' to reach your goal'
            : todayReviewed + ' reviews today, goal ' + stats.dailyGoal}
        </p>
        <button className="link-btn" onClick={editGoal}>
          Change goal
        </button>
      </div>
    </section>
  );
}

const WALL_BOOKS = 26;
// Turned books come first, where the eye and a small screen begin. After them,
// the newest of the others.
function wallWords(words: SavedWord[], now: number) {
  const newest = words.toSorted((a, b) => b.savedAt - a.savedAt);
  const due = newest.filter((w) => isDue(w, now)).slice(0, WALL_BOOKS - 6);
  return [...due, ...newest.filter((w) => !isDue(w, now))].slice(0, WALL_BOOKS);
}

interface Props extends DashboardProps, GameActions {
  play: OpenGame;
  now: number;
  activity: ReturnType<typeof useWordProgress>;
  addWord: () => void;
  importWords: () => void;
  onPick: (word: SavedWord) => void;
  onOpen: (word: SavedWord) => void;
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
    onOpen,
    play,
    start,
  } = props;
  const next = focusWord(words, now);
  const heading = (
    <p className="wall-date">
      <span className="wall-title" role="heading" aria-level={1}>
        Today
      </span>{' '}
      <span>
        {new Date(now).toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
      </span>
    </p>
  );
  if (!next)
    return (
      <>
        <section className="wall" aria-label="Your shelf">
          <div className="wall-inner">
            <div className="wall-copy">
              {heading}
              <h2>Your shelf is ready for its first word</h2>
              <p>
                {embedded
                  ? 'Save a word while you read and it becomes a book here. Practice it and the book grows.'
                  : 'Every word you save becomes a book. Practice it and the book grows taller.'}
              </p>
              <div className="wall-actions">
                <button className="btn primary" onClick={addWord} disabled={busy}>
                  <Plus />
                  Add word
                </button>
                <button className="btn clear" disabled={busy} onClick={importWords}>
                  <Import />
                  Import
                </button>
              </div>
              <button
                className="play-starters"
                disabled={busy || !activity.sessions}
                onClick={() => start('typing', [], true)}
              >
                Save 3 starter words and play <ArrowRight />
              </button>
            </div>
          </div>
          <div className="wall-inner" data-roomy="true">
            <Pip />
            <Shelf label="Empty shelf">
              {[148, 176, 160, 204].map((height, i) => (
                <span key={i} className="ghost-book" style={{ height, width: 46 + i * 3 }} />
              ))}
            </Shelf>
          </div>
        </section>
        <div className="studio">
          <Games {...props} />
        </div>
      </>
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
  const practiced = settled.filter((w) => studyDay(latest(w)) === today);
  const challenge = dailyRecall(words, activity.sessions ?? [], now);
  const round =
    activity.sessions && challenge.remaining.length
      ? startPractice(challenge.remaining, 'typing', activity.sessions, now)
      : undefined;
  // Never surface due words or the daily clue's answer in the recent list.
  // Keep a new capture reachable even when the rest of the library is tiny.
  const intro = words.length === 1 && fresh.length === 1;
  const clue = intro ? undefined : round?.questions[0].word;
  const hidden = new Set(intro ? [] : challenge.remaining);
  let recent = (count ? [...fresh, ...settled] : practiced).filter((w) => !hidden.has(w));
  if (!recent.length && fresh.length && fresh[0].word !== clue) recent = [fresh[0]];
  // With nothing else to show, a word is safe unless it is the open clue.
  if (!recent.length) recent = settled.filter((w) => w.word !== clue);
  const extra = !count && progress.todayReviewed ? goalReviewWords(words, progress.remaining) : [];

  const disabled = busy || !activity.sessions;
  const date = new Date(getWordSRS(next, now).dueAt);
  const shown = wallWords(words, now);
  // Pip stands on the board while there is room, and on the books after that.
  const roomy = shown.length < 13;
  const pip = <Pip mood={progress.remaining ? 'ready' : 'happy'} />;
  return (
    <>
      <section className="wall" aria-label="Review schedule">
        <div className="wall-inner">
          <div className="wall-copy">
            {heading}
            <h2>
              {due
                ? due + (due === 1 ? ' word to recall' : ' words to recall')
                : count
                  ? count + (count === 1 ? ' new word' : ' new words')
                  : 'You’re caught up'}
            </h2>
            {due ? (
              <p>
                {due === 1 ? 'One book has' : 'Some books have'} turned to the wall. Remember the
                word and it turns back.
                {fresh.length > 0 &&
                  ' ' +
                    fresh.length +
                    (fresh.length === 1 ? ' new word' : ' new words') +
                    ' after that.'}
              </p>
            ) : count ? (
              <p>
                Learn {count === 1 ? 'it' : 'them'} today. A book turns to the wall when it’s time
                to recall its word.
              </p>
            ) : (
              <p>
                Every book is facing you. Next review{' '}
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
              </p>
            )}
            <div className="wall-actions">
              <button className="btn primary" disabled={disabled} onClick={() => onPick(next)}>
                {count ? 'Start practice' : 'Practice early'}
                <ArrowRight />
              </button>
              <button className="btn clear" onClick={addWord} disabled={busy}>
                <Plus />
                Add word
              </button>
            </div>
          </div>
          {!roomy && pip}
        </div>
        <div className="wall-inner" data-roomy={roomy || undefined}>
          {roomy && pip}
          <Shelf label="Your newest and due words">
            {shown.map((item, i) => {
              const turned = isDue(item, now) || item.word === clue;
              return (
                <span
                  className="slot"
                  key={practiceKey(item.word)}
                  style={{ '--i': i } as CSSProperties}
                >
                  <Book
                    item={item}
                    reviews={activity.reviews.get(practiceKey(item.word))?.length}
                    hidden={turned}
                    disabled={disabled}
                    label={turned ? 'Recall a turned book' : 'Open ' + item.word}
                    onOpen={() => (turned ? onPick(item) : onOpen(item))}
                  />
                </span>
              );
            })}
            {words.length > shown.length && (
              <a className="shelf-more" href="#wordbook">
                {words.length - shown.length} more
              </a>
            )}
          </Shelf>
        </div>
      </section>
      <div className="studio">
        {activity.error && <p role="alert">{activity.error}</p>}
        <div className="play-today">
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
          <WeekCard {...{ progress, stats, editGoal }} />
        </div>
        {extra.length > 0 && (
          <button
            className="link-btn goal-extra"
            disabled={disabled}
            onClick={() => start('typing', extra)}
          >
            Finish your goal · {progress.remaining}{' '}
            {progress.remaining === 1 ? 'review' : 'reviews'} <ArrowRight />
          </button>
        )}
        <Games {...props} secret={new Set([...hidden, ...words.filter((w) => isDue(w, now))])} />
        {recent.length > 0 && (
          <section className="queue-words">
            <div className="section-heading">
              <h2>
                {count
                  ? 'Recent words'
                  : practiced.length
                    ? practiced.length +
                      (practiced.length === 1 ? ' word' : ' words') +
                      ' practiced today'
                    : 'Recent words'}
              </h2>
              <a className="link-btn" href="#wordbook">
                All {words.length} words
              </a>
            </div>
            <ul>
              {recent.slice(0, 5).map((item) => {
                const sentence = item.contextSentence || item.example;
                return (
                  <li key={item.word}>
                    <button className="queue-word" disabled={disabled} onClick={() => onPick(item)}>
                      <strong>
                        <span className="sr-only">Practice </span>
                        {item.word}
                      </strong>
                      {sentence ? (
                        <Sentence inline word={item.word} text={sentence} />
                      ) : (
                        <span className="queue-definition">{item.definition}</span>
                      )}
                      {item.srs && item.srs.dueAt > now ? (
                        <small>
                          review in {describeInterval((item.srs.dueAt - now) / 86_400_000)}
                        </small>
                      ) : (
                        <ArrowRight aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
