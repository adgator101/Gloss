import { useState } from 'react';
import { ACTIVITY_WINDOW, mergeActivity, practiceKey, studyDay, type SavedWord } from '@gloss/core';
import { Check, Flame, History } from 'lucide-react';
import type { DashboardProps } from './Dashboard.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './activity.css';

type ActivityProps = Pick<DashboardProps, 'stats' | 'progress' | 'words' | 'busy'> & {
  now: number;
  history: ReturnType<typeof useWordProgress>['history'];
  onHistory: (word: SavedWord) => void;
};

// Aggregate reviews include flashcards and popup quizzes. Only exercise history
// has per-word results, so never extrapolate daily accuracy or XP from it.
export function Activity({ stats, progress, history, words, now, onHistory, busy }: ActivityProps) {
  const [range, setRange] = useState(7);
  const [date, select] = useState('');
  const records = mergeActivity(stats);
  const calendar = Array.from({ length: ACTIVITY_WINDOW }, (_, i) => {
    const time = new Date(now);
    time.setDate(time.getDate() + i - ACTIVITY_WINDOW + 1);
    const day = studyDay(time.getTime());
    const entry = records.find((row) => row.day === day);
    return { day, time, active: !!entry, reviews: entry?.reviews ?? 0 };
  });
  const days = calendar.slice(-range);
  const current = days.find((d) => d.day === date) ?? days[days.length - 1];
  const peak = Math.max(1, ...days.map((d) => d.reviews));
  const sum = days.reduce((n, d) => n + d.reviews, 0);
  const monday = progress.week.reduce((n, d) => n + d.reviews, 0);
  const previous = calendar.slice(0, 7).reduce((n, d) => n + d.reviews, 0);
  const exercises = words.flatMap((word) => {
    const row = history.get(practiceKey(word.word))?.find((d) => d.day === current.day);
    return row ? [{ word, row }] : [];
  });
  const [all, setAll] = useState(false);
  const active = days.filter((d) => d.active).length;
  const label = current.time.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const today = days.at(-1)!;
  return (
    <section className="activity" aria-label="Review activity">
      <header>
        <div>
          <h2>
            {sum.toLocaleString()} {sum === 1 ? 'review' : 'reviews'}
          </h2>
          <p>
            {active} active {active === 1 ? 'day' : 'days'}
            {range === 7 && previous > 0
              ? ' · ' +
                (sum === previous
                  ? 'Same as'
                  : Math.abs(sum - previous) + (sum > previous ? ' more than' : ' fewer than')) +
                ' the previous 7 days'
              : ''}
          </p>
        </div>
        <div className="ranges" role="group" aria-label="Time range">
          {[7, ACTIVITY_WINDOW].map((n) => (
            <button
              key={n}
              aria-pressed={range === n}
              onClick={() => {
                setRange(n);
                select('');
                setAll(false);
              }}
            >
              {n} days
            </button>
          ))}
        </div>
      </header>
      <div className="activity-columns" role="group" aria-label="Reviews by date">
        {days.map(({ day, time, active, reviews }) => {
          const text = time.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            weekday: 'long',
          });
          const value = Math.max(4, Math.round((100 * reviews) / peak));
          return (
            <button
              key={day}
              aria-pressed={current.day === day}
              aria-current={today.day === day ? 'date' : undefined}
              title={text}
              onClick={() => {
                select(day);
                setAll(false);
              }}
            >
              <span>{reviews || ''}</span>
              <svg viewBox="0 0 24 100" preserveAspectRatio="none" aria-hidden="true">
                <rect
                  x="0"
                  y={100 - value}
                  width="24"
                  height={value}
                  rx={Math.min(7, value / 2)}
                  fill="currentColor"
                />
              </svg>
              <span>
                {range === 7
                  ? time.toLocaleDateString(undefined, { weekday: 'short' })
                  : time.getDate()}
              </span>
              <span className="sr-only">
                {text + ', ' + reviews + ' reviews' + (active ? ', streak day' : '')}
              </span>
              <i>{active && <Check aria-hidden="true" />}</i>
            </button>
          );
        })}
      </div>
      <div className="day-detail" aria-live="polite">
        <strong>{label}</strong>
        <span>
          {current.active ? (
            <>
              <Flame />{' '}
              {current.reviews
                ? current.reviews +
                  (current.reviews === 1 ? ' review' : ' reviews') +
                  ' · Streak day'
                : stats.lastLookupDate === current.day
                  ? 'Word lookup · Streak day'
                  : 'Active day · No reviews recorded'}
            </>
          ) : current === today ? (
            'Look up or review a word to count today.'
          ) : (
            'No activity recorded'
          )}
        </span>
        {exercises.length > 0 && (
          <div className="day-words">
            {(all ? exercises : exercises.slice(0, 4)).map(({ word, row }) => (
              <button
                key={word.word}
                disabled={busy}
                onClick={() => onHistory(word)}
                title="Open word history"
              >
                {word.word}{' '}
                <span>
                  {row.correct}/{row.attempts} correct
                </span>
                <History />
              </button>
            ))}
            {exercises.length > 4 && (
              <button aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : '+' + (exercises.length - 4) + ' more'}
              </button>
            )}
          </div>
        )}
      </div>
      <footer>
        <span>
          {monday} {monday === 1 ? 'review' : 'reviews'} since Monday
        </span>
        <span>Lookups and reviews keep your streak.</span>
      </footer>
    </section>
  );
}
