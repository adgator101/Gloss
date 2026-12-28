import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  activePracticeStats,
  attemptXp,
  describeInterval,
  getWordSRS,
  rankAt,
  type learningProgress,
  type PracticeSession,
  type SavedWord,
  type XpLine,
  type XpReason,
} from '@gloss/core';
import { Pip } from './Recall.tsx';
import { Book, Shelf } from './Shelf.tsx';
import { bookSize } from './books.ts';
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
function GrownShelf({ rows }: { rows: { item: SavedWord; before?: SavedWord }[] }) {
  const [grown, setGrown] = useState(calm);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Shelf label="Words from this round">
      {rows.map(({ item, before }, i) => (
        <span className="slot growing" key={item.word} style={{ '--i': i } as CSSProperties}>
          <Book item={item} size={bookSize(grown || !before ? item : before)} />
        </span>
      ))}
    </Shelf>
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
  const newRank = levelUp && rankAt(progress.level).title !== rankAt(start.level).title;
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
        <Pip mood={mood ?? (exact * 2 >= first.length ? 'happy' : 'ready')} />
      </div>
      <div className="summary-shelf" role="group" aria-label="Words you practiced" tabIndex={0}>
        <GrownShelf rows={practiced} />
        <ul className="session-results">
          {practiced.map(({ item }) => {
            const row = misses.get(key(item.word));
            return (
              <li key={item.word}>
                <strong>{item.word}</strong>
                <span>
                  {item.srs?.status === 'relearning' && session.mode === 'cards'
                    ? 'Again'
                    : row?.misses
                      ? row.recovered === row.misses
                        ? 'Recovered'
                        : 'Revisit'
                      : getWordSRS(item).status === 'mastered'
                        ? 'Mastered'
                        : 'Remembered'}
                </span>
                <small>
                  {item.srs && item.srs.interval >= 1
                    ? 'good for ' + describeInterval(item.srs.interval)
                    : 'again in ' + describeInterval(getWordSRS(item).interval)}
                </small>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="summary-score">
        <div className="xp-total">
          <strong>+{counted}</strong> <span>XP earned</span>
          <ul>
            {[...grouped].map(([reason, sum]) => (
              <li key={reason}>
                <span>{reasons[reason]}</span> <b>{sum}</b>
              </li>
            ))}
          </ul>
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
            <dt>Streak</dt>
            <dd>
              {progress.streak} {progress.streak === 1 ? 'day' : 'days'}
            </dd>
          </div>
        </dl>
        <div className="summary-level" data-up={levelUp}>
          <strong>
            {levelUp
              ? 'Level ' + progress.level + ' unlocked!'
              : 'Level ' + progress.level + ', ' + progress.title}
          </strong>
          <progress
            aria-label={'Level ' + progress.level + ' experience'}
            value={progress.xpInLevel}
            max={progress.levelSize}
          />
          <p>
            {newRank && <b>You’re now a {progress.title}. </b>}
            {progress.remaining
              ? progress.remaining +
                (progress.remaining === 1 ? ' more review' : ' more reviews') +
                ' to reach your goal'
              : 'Daily goal reached!'}
          </p>
        </div>
      </div>
      <div className="finish-actions">{children}</div>
    </div>
  );
}
