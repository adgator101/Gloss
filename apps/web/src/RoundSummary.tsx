import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  activePracticeStats,
  attemptXp,
  describeInterval,
  type learningProgress,
  type PracticeSession,
  type SavedWord,
  type XpLine,
  type XpReason,
} from '@gloss/core';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { NewMedals } from './Medals.tsx';
import { LevelUp } from './Level.tsx';
import { LevelBadge } from '../../../packages/mascot/src/LevelBadge.tsx';
import { FlatBook } from './Shelf.tsx';
import { flatSize } from './books.ts';
import { rankIndex } from '../../../packages/mascot/src/rank.ts';
import { calm } from './feel.ts';
import { play } from './sound.ts';

type Progress = ReturnType<typeof learningProgress>;

const reasons: Record<XpReason, string> = {
  recall: 'From memory',
  answer: 'Correct answers',
  match: 'Matched pairs',
  card: 'Cards reviewed',
  retry: 'Fixed on a retry',
  repeat: 'Extra practice',
  memory: 'Remembered days later',
  run: 'Answers in a row',
  perfect: 'Perfect round',
  goal: 'Daily goal reached',
};

function useCount(to: number) {
  const [value, setValue] = useState(() => (calm() ? to : 0));
  useEffect(() => {
    if (calm()) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(time) {
      const part = Math.min(1, Math.max(0, time - start) / 700);
      setValue(Math.round(to * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return value;
}

// Show the books as they were before the round, then let them grow.
function GrownBooks({
  rows,
}: {
  rows: { item: SavedWord; before?: SavedWord; note: string; missed: boolean }[];
}) {
  const [grown, setGrown] = useState(calm);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(timer);
  }, []);
  return (
    <ul className="summary-books" aria-label="Words you practiced">
      {rows.map(({ item, before, note, missed }, i) => (
        <li key={item.word} data-missed={missed} style={{ '--i': i } as CSSProperties}>
          <FlatBook
            item={item}
            note={note}
            part={flatSize(grown || !before ? item : before).part}
          />
        </li>
      ))}
    </ul>
  );
}

export function RoundSummary({
  title,
  session,
  before,
  words,
  gains,
  progress,
  start,
  stat,
  children,
  mood,
  note,
}: {
  title: string;
  session: PracticeSession;
  // The same words when the round began.
  before: SavedWord[];
  words: SavedWord[];
  gains: XpLine[];
  progress: Progress;
  start: Progress;
  stat?: { label: string; value: string };
  note?: ReactNode;
  mood?: 'happy' | 'ready';
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const total = session.attempts.reduce((sum, a) => sum + attemptXp(a), 0);
  const counted = useCount(total);
  const levelUp = progress.level > start.level;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    play(levelUp ? 'level' : 'finish');
  }, [levelUp]);
  const right = session.attempts.filter((a) => a.correct).length;
  const first = session.attempts.filter((a) => !a.retry);
  const exact = first.filter((a) => a.correct).length;
  const key = (w: string) => w.trim().toLowerCase();
  const practiced = [...new Set(session.attempts.map((a) => key(a.word)))].flatMap((word) => {
    const item = words.find((w) => key(w.word) === word);
    return item ? [{ item, before: before.find((w) => key(w.word) === word) }] : [];
  });
  const misses = new Map(activePracticeStats([session], words).map((r) => [key(r.word), r]));
  const grouped = new Map<XpReason, number>();
  for (const { reason, xp } of gains) grouped.set(reason, (grouped.get(reason) ?? 0) + xp);
  const rows = practiced.map(({ item, before }) => {
    const row = misses.get(key(item.word));
    const relearning = item.srs?.status === 'relearning';
    const next = item.srs && item.srs.interval >= 1 ? describeInterval(item.srs.interval) : '';
    return {
      item,
      before,
      missed: relearning,
      note: relearning
        ? row?.misses && row.recovered === row.misses
          ? 'Recovered, again soon'
          : 'Again soon'
        : next && 'Good for ' + next,
    };
  });
  return (
    <div className="summary">
      <div className="summary-top">
        <div>
          <h2 tabIndex={-1} ref={heading}>
            {title}
          </h2>
          <p className="summary-line">
            {right} of {session.attempts.length} correct
            {session.mode === 'cards' ? ' by your own rating' : ''}
          </p>
          {note}
        </div>
        {!levelUp && <Pip mood={mood ?? (exact * 2 >= first.length ? 'happy' : 'ready')} />}
      </div>
      {levelUp && <LevelUp progress={progress} before={start} />}
      <NewMedals before={start} after={progress} />
      <div className="summary-body">
        <section className="card">
          <h3>Your books</h3>
          <GrownBooks rows={rows} />
        </section>
        <section className="card">
          <div className="xp-total">
            <strong>+{counted}</strong> <span>XP</span>
            <ul>
              {[...grouped].map(([reason, sum]) => (
                <li key={reason}>
                  <span>{reasons[reason]}</span> <b>{sum}</b>
                </li>
              ))}
            </ul>
          </div>
          <div className="summary-level" data-rank={rankIndex(progress.level)}>
            <LevelBadge progress={progress} size={56} />
            <progress
              aria-label={'Level ' + progress.level + ' experience'}
              value={progress.xpInLevel}
              max={progress.levelSize}
            />
            <span>
              {progress.xpToNext} XP to level {progress.level + 1}
            </span>
          </div>
        </section>
      </div>
      <dl className="summary-stats">
        {session.mode !== 'cards' && (
          <div>
            <dt>First try</dt>
            <dd>{Math.round((exact * 100) / Math.max(1, first.length))}%</dd>
          </div>
        )}
        {stat && (
          <div>
            <dt>{stat.label}</dt>
            <dd>{stat.value}</dd>
          </div>
        )}
        <div>
          <dt>Goal</dt>
          <dd>
            {progress.remaining
              ? progress.remaining +
                (progress.remaining === 1 ? ' more review' : ' more reviews') +
                ' to go'
              : 'Daily goal reached!'}
          </dd>
        </div>
      </dl>
      <div className="finish-actions">{children}</div>
    </div>
  );
}
