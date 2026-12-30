import type { ReactNode } from 'react';
import { Flame, History } from 'lucide-react';
import type { LearningStats, learningProgress } from '@gloss/core';
import { pages } from './books.ts';
import { Link } from './Link.tsx';
import { LevelBadge } from '../../../packages/mascot/src/LevelBadge.tsx';

export function Topbar({
  page,
  hidden,
  stats,
  progress,
  busy,
  goHome,
  editStreak,
  showHistory,
  children,
}: {
  page: string;
  hidden: boolean;
  stats: LearningStats;
  progress: ReturnType<typeof learningProgress>;
  busy: boolean;
  goHome: () => void;
  editStreak: () => void;
  showHistory: () => void;
  children: ReactNode;
}) {
  const { level, title, xp, xpToNext, streak } = progress;
  return (
    <header className="topbar" hidden={hidden}>
      <div className="topbar-inner">
        <Link to="today" className="brand" title="Gloss home" onClick={goHome}>
          <img src="./favicon.svg" alt="" width="32" height="32" />
          <span>Gloss</span>
        </Link>
        <nav aria-label="Main">
          {pages.map(({ id, title }) => (
            <Link
              key={id}
              to={id}
              onClick={id === 'today' ? goHome : undefined}
              aria-current={page === id ? 'page' : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        <div className="standing">
          {stats.longestStreakDays > 0 && (
            <button
              disabled={busy}
              onClick={editStreak}
              className="stand-streak"
              title="Streak challenge"
            >
              <Flame aria-hidden="true" />
              {streak}
              <span className="sr-only">-day streak</span>
            </button>
          )}
          <Link
            to="progress"
            className="level-link"
            title={xpToNext + ' XP to level ' + (level + 1)}
          >
            <LevelBadge progress={progress} size={42} />
            <span>
              <b>
                <span className="sr-only">Level {level} </span>
                {title}
              </b>
              <small className="xp">{xp.toLocaleString()} XP</small>
              <span className="sr-only">{xpToNext} XP to go</span>
            </span>
          </Link>
        </div>
        <div className="topbar-tools">
          <button onClick={showHistory} disabled={busy} aria-label="History" title="History">
            <History />
          </button>
          {children}
        </div>
      </div>
    </header>
  );
}
