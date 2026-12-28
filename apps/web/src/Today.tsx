import { dailyRecall } from './dailyRecall.ts';
import { Pip, Stars } from './Recall.tsx';
import { ArrowRight, Check, ChevronRight, Flame, Import, Pencil, Plus, Zap } from 'lucide-react';
import { focusWord, getWordSRS, studyDay, XP_PER_LEVEL, type SavedWord } from '@gloss/core';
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
              <Pencil aria-hidden="true" />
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

function Cards() {
  return (
    <svg
      className="index-cards"
      aria-hidden="true"
      viewBox="0 0 100 88"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g transform="rotate(-16 44 48)" stroke="#2d544b">
        <rect x="13" y="14" width="58" height="61" rx="6" fill="#99c6ac" />
        <path d="M22 22h29M22 29h23" stroke="#467961" />
      </g>
      <g transform="rotate(8 54 45)" stroke="#294b41">
        <rect x="26" y="23" width="63" height="54" rx="6" fill="#fffdf5" />
        <path d="M37 39h28M37 48h41M37 57h32M37 66h18" stroke="#93afa1" />
        <path d="M37 39h28" strokeWidth="4" />
        <path d="M72 23v19l6-5 5 5V23Z" fill="#f2b347" />
      </g>
      <path d="M79 12V4m8 11 5-6m-2 13 7-1" stroke="#ae611f" strokeWidth="2.5" />
    </svg>
  );
}

interface Props extends DashboardProps {
  now: number;
  activity: ReturnType<typeof useWordProgress>;
  addWord: () => void;
  importWords: () => void;
  onPick: (word: SavedWord) => void;
}

export function Today({
  words,
  now,
  busy,
  activity,
  progress,
  addWord,
  importWords,
  onPick,
  start,
}: Props) {
  const next = focusWord(words, now);
  if (!next)
    return (
      <section className="empty-desk">
        <Pip />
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
  // Keep the answers to scheduled recall out of Today, including the recent list.
  const recent = count ? fresh : practiced;
  const extra = !count && progress.todayReviewed ? goalReviewWords(words, progress.remaining) : [];
  const challenge = dailyRecall(words, activity.sessions ?? [], now);
  const { earned, goal, remaining } = challenge;
  const disabled = busy || !activity.sessions;
  const date = new Date(getWordSRS(next, now).dueAt);
  return (
    <>
      {activity.error && <p role="alert">{activity.error}</p>}
      <section className="queue" aria-label="Review schedule">
        {count ? (
          <>
            <Cards />
            <div>
              <h2>{count === 1 ? '1 word ready' : count + ' words ready'}</h2>
              <p>
                {due
                  ? due + ' to review' + (fresh.length ? ' · ' + fresh.length + ' new' : '')
                  : 'New in your wordbook'}
              </p>
            </div>
            <button className="btn primary" disabled={disabled} onClick={() => onPick(next)}>
              Start practice <ArrowRight />
            </button>
          </>
        ) : (
          <>
            <Check className="queue-check" />
            <div>
              <h2>You’re caught up.</h2>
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
            </div>
            <button className="btn" disabled={disabled} onClick={() => onPick(next)}>
              Practice early
            </button>
          </>
        )}
      </section>
      {activity.sessions && (
        <section
          className={'daily-recall' + (remaining.length ? '' : ' completed')}
          aria-label="Daily recall"
        >
          <Pip mood={remaining.length ? 'ready' : 'happy'} />
          <div>
            <h2>
              Daily recall <Stars earned={earned} goal={goal} />
            </h2>
            <p>
              {remaining.length
                ? earned
                  ? earned + ' of ' + goal + ' words recalled today'
                  : 'Type ' + (goal === 1 ? 'one word' : goal + ' words') + ' from memory.'
                : 'All ' + (goal === 1 ? 'done' : goal + ' recalled') + '! Come back tomorrow.'}
            </p>
          </div>
          {remaining.length ? (
            <button
              className="btn"
              disabled={disabled}
              onClick={() => start('typing', remaining, true)}
            >
              {earned ? 'Continue recall' : 'Play now'} <ArrowRight />
            </button>
          ) : (
            <Check className="daily-check" aria-hidden="true" />
          )}
        </section>
      )}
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
