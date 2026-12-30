import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { practiceKey, studyCalendar, studyDay, type SavedWord } from '@gloss/core';
import { minutes } from './books.ts';
import type { DashboardProps } from './MorePractice.tsx';
import type { useWordProgress } from './useWordProgress.ts';

type ActivityProps = Pick<DashboardProps, 'stats' | 'words' | 'busy'> & {
  now: number;
  history: ReturnType<typeof useWordProgress>['history'];
  onHistory: (word: SavedWord) => void;
};

const CELL = 22;
const plural = (n: number, one: string, many = one + 's') =>
  n.toLocaleString() + ' ' + (n === 1 ? one : many);
// The shade answers one question: how far did this day get towards the goal?
function shade(reviews: number, active: boolean, goal: number) {
  if (!active) return 0;
  if (!reviews) return 1;
  if (reviews >= goal * 2) return 5;
  if (reviews >= goal) return 4;
  return reviews * 2 >= goal ? 3 : 2;
}
const legend = ['Nothing', 'Lookup', 'Some', 'Half', 'Goal', 'Double'];

// Aggregate reviews include flashcards and popup quizzes. Only exercise history
// has per-word results, so never extrapolate one from the other.
export function Activity({ stats, history, words, now, onHistory, busy }: ActivityProps) {
  const year = studyCalendar(stats, words, now);
  // An almost empty year says little. Show at least a season, up to a year.
  const first = year.findIndex((d) => d.active || d.added);
  const weeks = first < 0 ? 20 : Math.max(20, Math.min(53, 54 - Math.floor(first / 7)));
  const calendar = year.slice(-7 * weeks);
  const today = calendar.findLastIndex((d) => !d.future);
  const [selected, select] = useState<string>();
  const found = calendar.findIndex((d) => d.day === selected);
  const index = found < 0 ? today : found;
  const current = calendar[index];
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The present is on the right.
    const node = scroller.current;
    if (node) node.scrollLeft = node.scrollWidth;
  }, []);
  const time = new Date(current.day + 'T12:00:00');
  const added = words.filter((w) => studyDay(w.savedAt) === current.day);
  const exercises = words.flatMap((word) => {
    const row = history.get(practiceKey(word.word))?.find((d) => d.day === current.day);
    return row ? [{ word, row }] : [];
  });
  const [all, setAll] = useState(false);
  const active = calendar.filter((d) => d.active).length;
  const total = calendar.reduce((sum, d) => sum + d.reviews, 0);
  const describe = (i: number) => {
    const day = calendar[i];
    return (
      new Date(day.day + 'T12:00:00').toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }) +
      ', ' +
      (day.reviews ? plural(day.reviews, 'review') : day.active ? 'a lookup' : 'no activity')
    );
  };
  const choose = (i: number) => {
    select(calendar[Math.min(today, Math.max(0, i))].day);
    setAll(false);
  };
  function move(event: KeyboardEvent) {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (event.key === 'End') choose(today);
    else if (event.key === 'Home') choose(0);
    else if (step) choose(index + step);
    else return;
    event.preventDefault();
  }
  const months = Array.from({ length: weeks }, (_, week) => {
    const first = new Date(calendar[week * 7].day + 'T12:00:00');
    const before = week && new Date(calendar[week * 7 - 7].day + 'T12:00:00');
    return !before || before.getMonth() !== first.getMonth()
      ? first.toLocaleDateString(undefined, { month: 'short' })
      : '';
  });

  return (
    <section className="card activity" aria-label="Review activity">
      <div className="section-heading">
        <h2>{active ? plural(active, 'day') + ' with your words' : 'Your year of words'}</h2>
        <span>{plural(total, 'review')} in the past year</span>
      </div>
      <div className="year-block" data-weeks={weeks}>
        <div>
          <div className="year-scroll" ref={scroller}>
            <div
              className="year"
              role="slider"
              tabIndex={0}
              aria-label="Day"
              aria-valuemin={0}
              aria-valuemax={today}
              aria-valuenow={index}
              aria-valuetext={describe(index)}
              onKeyDown={move}
              onClick={(e) => {
                const cell = (e.target as Element).closest('[data-i]');
                if (cell) choose(Number(cell.getAttribute('data-i')));
              }}
            >
              <svg width={weeks * CELL} height={7 * CELL + 22} aria-hidden="true">
                {months.map(
                  (label, week) =>
                    label &&
                    // A label needs room before the next one or the edge.
                    week < weeks - 1 &&
                    !months[week + 1] && (
                      <text key={week} x={week * CELL} y={13}>
                        {label}
                      </text>
                    ),
                )}
                {calendar.map((day, i) =>
                  day.future ? null : (
                    <rect
                      key={day.day}
                      data-i={i}
                      data-shade={shade(day.reviews, day.active, stats.dailyGoal)}
                      data-on={i === index || undefined}
                      x={Math.floor(i / 7) * CELL + 1.5}
                      y={(i % 7) * CELL + 23.5}
                      width={CELL - 4}
                      height={CELL - 4}
                      rx={3}
                    >
                      <title>{describe(i)}</title>
                    </rect>
                  ),
                )}
              </svg>
            </div>
          </div>
          <div className="year-legend">
            {legend.map((label, i) => (
              <span key={label}>
                <i data-shade={i} aria-hidden="true" />
                {label}
              </span>
            ))}
          </div>
        </div>
        <div className="day-detail" aria-live="polite">
          <h3>
            {current.day === studyDay(now)
              ? 'Today'
              : time.toLocaleDateString(undefined, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
          </h3>
          {current.active || added.length ? (
            <>
              <dl>
                <div>
                  <dt>Reviews</dt>
                  <dd>{current.reviews}</dd>
                </div>
                {current.reviews > 0 &&
                  (current.correct ?? current.xp ?? current.ms) !== undefined && (
                    <div>
                      <dt>Correct</dt>
                      <dd>
                        {Math.round((100 * (current.correct ?? 0)) / Math.max(1, current.reviews))}%
                      </dd>
                    </div>
                  )}
                {current.xp !== undefined && (
                  <div>
                    <dt>XP</dt>
                    <dd>{current.xp}</dd>
                  </div>
                )}
                {current.ms !== undefined && (
                  <div>
                    <dt>Time</dt>
                    <dd>{minutes(current.ms)}</dd>
                  </div>
                )}
                {current.lookups !== undefined && (
                  <div>
                    <dt>Lookups</dt>
                    <dd>{current.lookups}</dd>
                  </div>
                )}
                {added.length > 0 && (
                  <div>
                    <dt>Saved</dt>
                    <dd>{plural(added.length, 'word')}</dd>
                  </div>
                )}
              </dl>
              {exercises.length > 0 && (
                <div className="day-words">
                  {(all ? exercises : exercises.slice(0, 8)).map(({ word, row }) => (
                    <button key={word.word} disabled={busy} onClick={() => onHistory(word)}>
                      {word.word}{' '}
                      <span>
                        {row.correct}/{row.attempts} correct
                      </span>
                    </button>
                  ))}
                  {exercises.length > 8 && (
                    <button aria-expanded={all} onClick={() => setAll(!all)}>
                      {all ? 'Show fewer' : exercises.length - 8 + ' more'}
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <p>
              {index === today
                ? 'Look up or review a word and today gets its colour.'
                : 'Nothing recorded on this day.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
