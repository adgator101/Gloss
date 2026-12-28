import { useState } from 'react';
import { Games, type GameActions } from './Games.tsx';
import { Trail, Week } from './Trail.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { RecallField, Stars } from './Recall.tsx';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Flame,
  Import,
  ChevronDown,
  Plus,
  Zap,
} from 'lucide-react';
import {
  startPractice,
  type PracticeRound,
  focusWord,
  getWordSRS,
  studyDay,
  XP_PER_LEVEL,
  type SavedWord,
} from '@gloss/core';
import { embedded, goalReviewWords } from './library.ts';
import type { useWordProgress } from './useWordProgress.ts';
import type { DashboardProps } from './Dashboard.tsx';
import { Sentence } from './Focus.tsx';

export function StudyStats({
  stats,
  progress,
  editGoal,
}: Pick<DashboardProps, 'stats' | 'progress' | 'editGoal'>) {
  const { todayReviewed, level, xp, xpInLevel, streak } = progress;
  return (
    <div className="study-stats">
      <a className="study-score" href="#progress" title="View your progress">
        <span>
          <Flame aria-hidden="true" />
          {stats.longestStreakDays ? streak + '-day streak' : 'Start a streak'}
        </span>
        <span>
          <Zap aria-hidden="true" />
          {xp.toLocaleString()} XP
        </span>
      </a>
      <div className="study-meters">
        <div className="goal-label">
          <span>Daily goal</span>
          <span>
            {todayReviewed} / {stats.dailyGoal}
            <button aria-label="Edit daily goal" title="Edit daily goal" onClick={editGoal}>
              <ChevronDown aria-hidden="true" />
            </button>
          </span>
        </div>
        <progress
          aria-label="Daily review goal"
          value={Math.min(todayReviewed, stats.dailyGoal)}
          max={stats.dailyGoal}
        />
        <a className="level-label" href="#progress">
          Level {level} <span>{XP_PER_LEVEL - xpInLevel} XP to go</span>
        </a>
      </div>
    </div>
  );
}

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
              <ArrowRight />
            </button>
          </div>
        </form>
      ) : (
        <div className="all-stars">
          <Check />
          <p>{goal === 1 ? 'Word recalled!' : 'All ' + goal + ' recalled!'} Come back tomorrow.</p>
        </div>
      )}
    </section>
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

export function Today({
  review,
  addSentence,
  words,
  now,
  busy,
  activity,
  progress,
  addWord,
  importWords,
  onPick,
  play,
  start,
}: Props) {
  const games = <Games {...{ review, addSentence, words, start, now, busy }} />;
  const next = focusWord(words, now);
  if (!next)
    return (
      <>
        <section className="empty-desk">
          <Trail />
          <h2>Add your first word</h2>
          <p>
            {embedded
              ? 'Save a word while you read, or add one here. Its sentence will be part of your practice.'
              : 'Save a word you want to remember. Type it from memory in Daily recall to earn 10 XP.'}
          </p>
          <div>
            <button className="btn primary" onClick={addWord} disabled={busy}>
              <Plus />
              Add word
            </button>
            <button className="link-btn" disabled={busy} onClick={importWords}>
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
        </section>
        {games}
      </>
    );

  const fresh = words
    .filter((w) => getWordSRS(w, now).status === 'new')
    .sort((a, b) => b.savedAt - a.savedAt);
  const due = words.filter((w) => {
    const srs = getWordSRS(w, now);
    return srs.status !== 'new' && srs.dueAt <= now;
  }).length;
  const count = fresh.length + due;
  const today = studyDay(now);
  const practiced = words
    .filter(
      (w) => w.srs?.lastReviewedAt && studyDay(w.srs.lastReviewedAt) === today && w.srs.dueAt > now,
    )
    .sort((a, b) => b.srs!.lastReviewedAt! - a.srs!.lastReviewedAt!);
  const challenge = dailyRecall(words, activity.sessions ?? [], now);
  const round =
    activity.sessions && challenge.remaining.length
      ? startPractice(challenge.remaining, 'typing', activity.sessions, now)
      : undefined;
  // Never surface due words or the daily clue's answer in the recent list.
  // Keep a new capture reachable even when the rest of the library is tiny.
  const intro = words.length === 1 && fresh.length === 1;
  const hidden = new Set(intro ? [] : challenge.remaining);
  const recent = (count ? fresh : practiced).filter((w) => !hidden.has(w));
  if (!recent.length && fresh.length && round && fresh[0].word !== round.questions[0].word)
    recent.push(fresh[0]);
  const extra = !count && progress.todayReviewed ? goalReviewWords(words, progress.remaining) : [];

  const disabled = busy || !activity.sessions;
  const date = new Date(getWordSRS(next, now).dueAt);
  return (
    <>
      {activity.error && <p role="alert">{activity.error}</p>}
      <section className="queue" aria-label="Review schedule">
        <Trail celebrate={!progress.remaining} />
        <div className="trail-copy">
          <span className="trail-label">
            <span aria-hidden="true" />{' '}
            {progress.remaining ? 'Today’s practice' : 'Daily goal reached'}
          </span>
          <h2>
            {count ? count + (count === 1 ? ' word ready' : ' words ready') : 'You’re caught up.'}
          </h2>
          {count ? (
            <p>
              {due
                ? fresh.length
                  ? due + ' to review · ' + fresh.length + ' new'
                  : 'Try recalling ' + (due === 1 ? 'this word' : 'these words') + ' without hints.'
                : 'New in your wordbook'}
            </p>
          ) : (
            <p>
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
            </p>
          )}
          <button className="btn primary" disabled={disabled} onClick={() => onPick(next)}>
            {count ? 'Start practice' : 'Practice early'}
            <ArrowRight />
          </button>
        </div>
      </section>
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
        <Week progress={progress} />
      </div>
      {games}
      {recent.length > 0 && (
        <section className="queue-words">
          <div className="queue-heading">
            <h2>
              {count
                ? 'Recent words'
                : 'Practiced today · ' +
                  practiced.length +
                  (practiced.length === 1 ? ' word' : ' words')}
            </h2>
            <a href="#wordbook">
              Wordbook <ChevronRight />
            </a>
          </div>
          <ul>
            {recent.slice(0, 6).map((item) => {
              const sentence = item.contextSentence || item.example;
              return (
                <li key={item.word}>
                  <button className="queue-word" disabled={disabled} onClick={() => onPick(item)}>
                    <span className="entry-word">
                      <strong>
                        <span className="sr-only">Practice </span>
                        {item.word}
                      </strong>
                      <em>{item.partOfSpeech}</em>
                    </span>
                    {sentence ? (
                      <Sentence inline word={item.word} text={sentence} />
                    ) : (
                      <span className="queue-definition">{item.definition}</span>
                    )}
                    <ArrowRight aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {extra.length > 0 && (
        <button
          className="link-btn goal-extra"
          disabled={disabled}
          onClick={() => start('typing', extra)}
        >
          Finish your goal · {progress.remaining} {progress.remaining === 1 ? 'review' : 'reviews'}{' '}
          <ArrowRight />
        </button>
      )}
    </>
  );
}
