import type { learningProgress } from '@gloss/core';
import { ArrowUpRight, Keyboard, Play } from 'lucide-react';

interface StudioLauncherProps {
  progress: ReturnType<typeof learningProgress>;
  goal: number;
  empty: boolean;
  compact?: boolean;
}

function openStudio(mode?: 'daily' | 'typing') {
  const url = chrome.runtime.getURL('studio/index.html' + (mode ? '#' + mode : ''));
  void chrome.tabs.create({ url });
}

export function StudioLauncher({ progress, goal, empty, compact }: StudioLauncherProps) {
  const { level, todayReviewed, remaining, streak } = progress;
  const title = empty
    ? 'Your first five words'
    : !remaining
      ? 'Daily goal reached!'
      : streak
        ? 'Keep your streak'
        : 'Start your streak';
  return (
    <section
      aria-label="Practice in Studio"
      className={'gloss-lesson' + (compact && !empty ? ' compact' : '')}
    >
      <img src="./studio/quest.svg" alt="" />
      <div>
        {!compact || empty ? <h2>{title}</h2> : null}
        {empty ? (
          <p>Try a starter session in Studio.</p>
        ) : (
          <p>
            Level {level} <span>·</span> {todayReviewed} / {goal} reviews today
          </p>
        )}
        <div className="gloss-lesson-actions">
          <button
            type="button"
            title="Open in Gloss Studio"
            onClick={() => openStudio(empty ? undefined : 'daily')}
          >
            {empty ? <ArrowUpRight size={15} /> : <Play size={12} fill="currentColor" />}
            {empty ? 'Explore Studio' : 'Daily session'}
          </button>
          {compact && !empty && (
            <button type="button" title="Open in Gloss Studio" onClick={() => openStudio('typing')}>
              <Keyboard size={15} /> Typing recall
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
