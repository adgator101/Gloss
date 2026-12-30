import { Link } from './Link.tsx';
import { goals, metals } from './trophies.ts';
import { useState } from 'react';
import { BookOpenCheck, Check, Flame, Sparkles } from 'lucide-react';
import { streakTargets, type learningProgress } from '@gloss/core';
import { Modal } from './Dialogs.tsx';
import './medals.css';

type Progress = ReturnType<typeof learningProgress>;

const tracks = [
  {
    key: 'bestStreak',
    title: 'On fire',
    unit: 'days in a row',
    goals: goals.bestStreak,
    Icon: Flame,
  },
  {
    key: 'totalReviews',
    title: 'Page turner',
    unit: 'reviews',
    goals: goals.totalReviews,
    Icon: BookOpenCheck,
  },
  {
    key: 'correctReviews',
    title: 'Sharp eye',
    unit: 'correct reviews',
    goals: goals.correctReviews,
    Icon: Sparkles,
  },
] as const;

function Medal({ track, tier }: { track: (typeof tracks)[number]; tier: number }) {
  const { Icon } = track;
  return (
    <span className="medal" data-tier={tier} aria-hidden="true">
      <i />
      <Icon strokeWidth={2.4} />
    </span>
  );
}

// Award from the lifetime counters. A streak breaking or a session aging out
// of the log cannot take an earned medal away.
function earnedMedals(before: Progress, after: Progress) {
  return tracks.flatMap((track) => {
    const tier = track.goals.findLastIndex((goal) => after[track.key] >= goal);
    return tier >= 0 && before[track.key] < track.goals[tier]
      ? [{ track, tier, name: metals[tier] + ' · ' + track.title }]
      : [];
  });
}

export function MedalShelf({ progress, share = false }: { progress: Progress; share?: boolean }) {
  return (
    <section className="card medals" aria-label="Medals">
      <h2>Medals</h2>
      <p>Each medal grows from bronze to platinum. Your best streak stays on the shelf.</p>
      <ul>
        {tracks.map((track) => {
          const value = progress[track.key];
          const tier = track.goals.findLastIndex((goal) => value >= goal);
          const next = track.goals[tier + 1];
          return (
            <li key={track.key}>
              <Medal track={track} tier={tier} />
              <div>
                <h3>{track.title}</h3>
                <small>
                  {tier >= 0 && metals[tier] + ' · '}
                  {value.toLocaleString()}{' '}
                  {value === 1
                    ? track.unit.replace('days', 'day').replace('reviews', 'review')
                    : track.unit}
                </small>
                {next ? (
                  <>
                    <progress
                      value={value}
                      max={next}
                      aria-label={track.title + ' toward ' + metals[tier + 1]}
                    />
                    <b>
                      {next - value} more for {metals[tier + 1].toLowerCase()}
                    </b>
                  </>
                ) : (
                  <b>All four tiers earned</b>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {share && (
        <Link to="friends" recap="trophies" className="link-btn">
          Share trophy collection
        </Link>
      )}
    </section>
  );
}

export function NewMedals({ before, after }: { before: Progress; after: Progress }) {
  const earned = earnedMedals(before, after);
  if (!earned.length) return null;
  return (
    <div className="new-medals">
      {earned.map(({ track, tier, name }) => (
        <div key={track.key}>
          <Medal track={track} tier={tier} />
          <div>
            <small>Medal earned</small>
            <strong>{name}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}

export function StreakPicker({
  progress,
  busy,
  error,
  onClose,
  save,
}: {
  progress: Progress;
  busy: boolean;
  error: string;
  onClose: () => void;
  save: (days: number) => void;
}) {
  const { streak, bestStreak, week } = progress;
  const [days, choose] = useState(progress.streakTarget);
  const counted = week.some((d) => d.today && d.active);
  const remaining = days - streak;
  return (
    <Modal title="Streak challenge" busy={busy} onClose={onClose} className="streak-picker">
      <div className="streak-preview">
        <div>
          <strong>
            {streak} / {days} days
          </strong>
          <span>
            Best streak · {bestStreak} {bestStreak === 1 ? 'day' : 'days'}
          </span>
        </div>
        <Medal track={tracks[0]} tier={streakTargets.findIndex((n) => n === days)} />
        <progress aria-label="Consecutive days" max={days} value={Math.min(streak, days)} />
        <p aria-live="polite">
          {remaining <= 0
            ? counted
              ? 'Challenge complete! Keep it going tomorrow.'
              : 'Challenge complete! Look up or review a word to keep it going today.'
            : (counted ? 'Today counts. ' : '') +
              remaining +
              (remaining === 1 ? ' more day' : ' more days') +
              ' to reach your target.'}
        </p>
      </div>
      <div className="streak-options" role="group" aria-label="Consecutive day target">
        {streakTargets.map((n, i) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === days}
            disabled={busy}
            data-initial={n === progress.streakTarget || undefined}
            onClick={() => choose(n)}
          >
            <Medal track={tracks[0]} tier={i} />
            <strong>{n} days</strong>
            <small>{metals[i]}</small>
            {bestStreak >= n && (
              <span className="earned">
                <Check size={14} /> Earned
              </span>
            )}
          </button>
        ))}
      </div>
      <p>
        Look up or review one word each day. Missing a day resets your streak. Changing your target
        keeps every day you earned.
      </p>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy} onClick={() => save(days)}>
        Save challenge
      </button>
    </Modal>
  );
}
