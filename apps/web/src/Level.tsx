import type { ReactNode } from 'react';
import { Check, Flame, Pencil } from 'lucide-react';
import { ranks, studyDay, type LearningStats, type learningProgress } from '@gloss/core';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { gear, gearAt, rankIndex, withArticle } from '../../../packages/mascot/src/rank.ts';
import { LevelBadge } from '../../../packages/mascot/src/LevelBadge.tsx';
import './level.css';

type Progress = ReturnType<typeof learningProgress>;

// Everything about standing in one place: level, what it takes, what it brings.
export function LevelCard({
  progress,
  stats,
  now,
  children,
  busy,
  editStreak,
}: {
  progress: Progress;
  stats: LearningStats;
  now: number;
  children?: ReactNode;
  busy: boolean;
  editStreak: () => void;
}) {
  const { level, title, xpInLevel, levelSize, xpToNext, streak, week } = progress;
  const today = stats.activity?.find((row) => row.day === studyDay(now))?.xp ?? 0;
  const next = ranks.find((rank) => rank.level > level);
  const counted = week.some((d) => d.today && d.active);
  return (
    <section className="card level-card" aria-label="Your level" data-rank={rankIndex(level)}>
      <div className="level-top">
        <LevelBadge progress={progress} size={76} />
        <div>
          <h2>Level {level}</h2>
          <p className="rank-name">{title}</p>
        </div>
        {today > 0 && <span className="xp-today">+{today} XP today</span>}
      </div>
      <progress
        aria-label={'Level ' + level + ' experience'}
        value={xpInLevel}
        max={levelSize}
        className="xp-bar"
      />
      <p className="xp-line">
        <b>{xpToNext} XP</b> to level {level + 1}
      </p>
      {next && (
        <div className="next-gift">
          <Pip level={next.level} />
          <p>
            Level {next.level}: Pip gets {gear[rankIndex(next.level)]}
          </p>
        </div>
      )}
      <div className="streak-row">
        <button disabled={busy} onClick={editStreak} title="Edit streak challenge">
          <span className="sr-only">Edit streak challenge </span>
          <Flame aria-hidden="true" />
          <b>{stats.longestStreakDays ? streak + '-day streak' : 'No streak yet'}</b>
          <span className="challenge-label">{progress.streakTarget}-day challenge</span>
          <Pencil aria-hidden="true" />
        </button>
        <ol aria-label="This week">
          {week.map(({ day, active, today }) => {
            const date = new Date(day + 'T12:00:00');
            return (
              <li
                key={day}
                data-active={active}
                aria-current={today ? 'date' : undefined}
                aria-label={
                  date.toLocaleDateString(undefined, { weekday: 'long' }) +
                  (active ? ', active' : '')
                }
              >
                {date.toLocaleDateString(undefined, { weekday: 'narrow' })}
                <i>{active && <Check aria-hidden="true" />}</i>
              </li>
            );
          })}
        </ol>
        <p>
          {!counted
            ? streak
              ? 'Look up or review a word to keep it going.'
              : 'One lookup or review starts a streak.'
            : streak >= progress.streakTarget
              ? 'Challenge complete! Keep going tomorrow.'
              : 'Today counts. ' +
                (progress.streakTarget - streak) +
                (progress.streakTarget - streak === 1 ? ' more day' : ' more days') +
                ' to go.'}
        </p>
      </div>
      {children}
    </section>
  );
}

// The moment itself. Shown once, over the results of the round that earned it.
export function LevelUp({ progress, before }: { progress: Progress; before: Progress }) {
  const promoted = rankIndex(progress.level) > rankIndex(before.level);
  return (
    <div className="level-up" data-rank={rankIndex(progress.level)}>
      <span className="burst" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      {promoted ? (
        <Pip mood="happy" level={progress.level} />
      ) : (
        <LevelBadge progress={progress} size={112} />
      )}
      <div>
        <h3>Level {progress.level} unlocked!</h3>
        <p>
          {promoted
            ? 'You’re now ' +
              withArticle(progress.title) +
              ', and Pip gets ' +
              gearAt(progress.level) +
              '.'
            : 'Keep going, ' + progress.title + '.'}
        </p>
      </div>
    </div>
  );
}

export function Ranks({ progress }: { progress: Progress }) {
  const current = rankIndex(progress.level);
  return (
    <ol className="rank-list">
      {ranks.map((rank, i) => (
        <li
          key={rank.title}
          data-rank={i}
          data-reached={i <= current}
          aria-current={i === current ? 'step' : undefined}
        >
          <Pip level={rank.level} />
          <strong>{rank.title}</strong>
          <span>Level {rank.level}</span>
          <span>{gear[i]}</span>
        </li>
      ))}
    </ol>
  );
}
