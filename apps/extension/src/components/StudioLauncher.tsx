import { focusWord, isDueForReview, type SavedWord, type learningProgress } from '@gloss/core';
import { ArrowUpRight, Keyboard, Play } from 'lucide-react';

interface StudioLauncherProps {
  progress: ReturnType<typeof learningProgress>;
  goal: number;
  words: SavedWord[];
  compact?: boolean;
}

function openStudio(mode?: 'daily' | 'typing' | 'focus') {
  const url = chrome.runtime.getURL('studio/index.html' + (mode ? '#' + mode : ''));
  void chrome.tabs.create({ url });
}

export function StudioLauncher({ progress, goal, words, compact }: StudioLauncherProps) {
  const { level, todayReviewed } = progress;
  const item = focusWord(words);
  const empty = !item;
  // A returning learner may open straight into recall. Never put an answer
  // above the quiz on the Study tab or in a launch URL.
  const preview = item && (!item.srs || item.srs.status === 'new') ? item : undefined;
  const early = item && !preview && !isDueForReview(item);
  return (
    <section
      aria-label="Practice in Studio"
      className={'gloss-lesson' + (compact && !empty ? ' compact' : '')}
    >
      <div>
        {(!compact || empty) && (
          <>
            <span className="lesson-kicker">{preview ? 'From your wordbook' : 'Gloss Studio'}</span>
            <h2>
              {preview?.word ??
                (empty ? 'Your first word' : early ? 'No reviews due' : 'Recall a word')}
            </h2>
          </>
        )}
        {empty ? (
          <p>Try a short lesson with “lucid”.</p>
        ) : (
          <>
            {early && !compact && item?.srs && (
              <p>
                Next review{' '}
                {new Date(item.srs.dueAt).toLocaleString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </p>
            )}
            <p>
              Level {level} <span>·</span> {todayReviewed} / {goal} reviews today
            </p>
            {!compact && (
              <progress
                value={Math.min(todayReviewed, goal)}
                max={goal}
                aria-label="Daily review goal"
              />
            )}
          </>
        )}
        <div className="gloss-lesson-actions">
          {(!compact || empty) && (
            <button
              type="button"
              title="Open in Gloss Studio"
              onClick={() => openStudio(empty ? undefined : 'focus')}
            >
              <ArrowUpRight size={15} />{' '}
              {empty ? 'Explore Studio' : early ? 'Practice early' : 'Practice word'}
            </button>
          )}
          {compact && !empty && (
            <button type="button" title="Open in Gloss Studio" onClick={() => openStudio('daily')}>
              <Play size={12} fill="currentColor" /> Daily session
            </button>
          )}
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
