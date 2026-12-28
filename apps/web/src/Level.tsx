import type { ReactNode } from 'react';
import { Flame } from 'lucide-react';
import { ranks, studyDay, type LearningStats, type learningProgress } from '@gloss/core';
import { Pip } from './Recall.tsx';
import { gear, gearAt, rankIndex, withArticle } from './rank.ts';
import './level.css';

type Progress = ReturnType<typeof learningProgress>;

// A rosette with the level in the middle and the way to the next one around it.
export function LevelBadge({ progress, size = 44 }: { progress: Progress; size?: number }) {
  const { level, xpInLevel, levelSize } = progress;
  const part = (100 * xpInLevel) / levelSize;
  return (
    <svg
      className="level-badge"
      data-rank={rankIndex(level)}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="28" fill="none" stroke="var(--ring, #1b1d3f24)" strokeWidth="6" />
      <circle
        className="level-ring"
        cx="32"
        cy="32"
        r="28"
        fill="none"
        stroke="var(--rank)"
        strokeWidth="6"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - part}
        transform="rotate(-90 32 32)"
      />
      <circle cx="32" cy="32" r="21.5" fill="var(--rank)" />
      <text x="32" y="33" textAnchor="middle" dominantBaseline="central">
        {level}
      </text>
    </svg>
  );
}

// Everything about standing in one place: level, what it takes, what it brings.
export function LevelCard({
  progress,
  stats,
  now,
  children,
}: {
  progress: Progress;
  stats: LearningStats;
  now: number;
  children?: ReactNode;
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
        {today > 0 && <span className="xp-today">+{today} today</span>}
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
        <Flame aria-hidden="true" />
        <p>
          <b>{stats.longestStreakDays ? streak + '-day streak' : 'No streak yet'}</b>
          <span>
            {counted ? 'Today counts.' : streak ? 'One word keeps it.' : 'One word starts it.'}
          </span>
        </p>
        <ol aria-label="This week">
          {week.map(({ day, active, today }) => (
            <li
              key={day}
              data-active={active}
              aria-current={today ? 'date' : undefined}
              aria-label={
                new Date(day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' }) +
                (active ? ', active' : '')
              }
            />
          ))}
        </ol>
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
