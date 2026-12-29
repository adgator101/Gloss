import { GOAL_XP } from '@gloss/core';
import { Pencil } from 'lucide-react';
import type { LearningStats, learningProgress } from '@gloss/core';

export function Goal({
  stats,
  progress,
  edit,
  busy,
  short = false,
}: {
  stats: LearningStats;
  progress: ReturnType<typeof learningProgress>;
  edit?: () => void;
  busy: boolean;
  short?: boolean;
}) {
  const { todayReviewed, remaining } = progress;
  return (
    <div className="goal">
      <div>
        <span>
          {remaining ? (
            <>
              <b>{todayReviewed}</b> of {stats.dailyGoal} {!short && 'reviews '}today
            </>
          ) : (
            <b>Daily goal reached</b>
          )}
        </span>
        {!short && remaining > 0 && !progress.goalBonusEarned && (
          <small className="goal-prize">+{GOAL_XP} XP</small>
        )}
        {edit && (
          <button
            aria-label="Edit daily goal"
            title="Edit daily goal"
            disabled={busy}
            onClick={edit}
          >
            <Pencil aria-hidden="true" />
          </button>
        )}
      </div>
      <progress
        aria-label="Daily review goal"
        value={Math.min(todayReviewed, stats.dailyGoal)}
        max={stats.dailyGoal}
      />
    </div>
  );
}
