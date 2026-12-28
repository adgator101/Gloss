import type { ReactNode } from 'react';
import { Flame, History, Pencil } from 'lucide-react';
import type { LearningStats, learningProgress } from '@gloss/core';
import { pages } from './books.ts';

export function Topbar({
  page,
  onWall,
  hidden,
  stats,
  progress,
  busy,
  goHome,
  editGoal,
  showHistory,
  children,
}: {
  page: string;
  onWall: boolean;
  hidden: boolean;
  stats: LearningStats;
  progress: ReturnType<typeof learningProgress>;
  busy: boolean;
  goHome: () => void;
  editGoal: () => void;
  showHistory: () => void;
  children: ReactNode;
}) {
  const { todayReviewed, level, title, xp, xpInLevel, levelSize, xpToNext, streak } = progress;
  return (
    <header className={'topbar' + (onWall ? ' on-wall' : '')} hidden={hidden}>
      <div className="topbar-inner">
        <a href="#today" className="brand" title="Gloss Studio home" onClick={goHome}>
          <img src="./favicon.svg" alt="" width="32" height="32" />
          Gloss
        </a>
        <nav aria-label="Studio">
          {pages.map(({ id, title }) => (
            <a
              key={id}
              href={'#' + id}
              onClick={id === 'today' ? goHome : undefined}
              aria-current={page === id ? 'page' : undefined}
            >
              {title}
            </a>
          ))}
        </nav>
        <div className="standing">
          <a href="#progress" className="stand-streak" title="Your streak">
            <Flame aria-hidden="true" />
            <span>{stats.longestStreakDays ? streak + '-day streak' : 'Start a streak'}</span>
          </a>
          <div className="stand-goal">
            <div>
              <span>
                {todayReviewed} of {stats.dailyGoal} today
              </span>
              <button
                aria-label="Edit daily goal"
                title="Edit daily goal"
                disabled={busy}
                onClick={editGoal}
              >
                <Pencil aria-hidden="true" />
              </button>
            </div>
            <progress
              aria-label="Daily review goal"
              value={Math.min(todayReviewed, stats.dailyGoal)}
              max={stats.dailyGoal}
            />
          </div>
          <a href="#progress" className="stand-level" title={title + ', level ' + level}>
            <span>
              <b>Level {level}</b> <span className="xp">{xp.toLocaleString()} XP</span>
            </span>
            <progress aria-hidden="true" value={xpInLevel} max={levelSize} />
            <span className="sr-only">{xpToNext} XP to go</span>
          </a>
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
