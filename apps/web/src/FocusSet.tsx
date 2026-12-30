import { useEffect, useEffectEvent, useRef } from 'react';
import { ArrowRight, Check, CircleCheck, Clock3, RotateCcw, X } from 'lucide-react';
import { attemptXp, drillSkill, type PracticeAttempt, type SavedWord } from '@gloss/core';
import { Link } from './Link.tsx';
import './focusSet.css';

export interface FocusSlot {
  word: string;
  savedAt: number;
  attempts?: PracticeAttempt[];
}

interface FocusBarProps {
  position: number;
  size: number;
  onExit: () => void;
  busy: boolean;
}

export function FocusBar({ position, size, onExit, busy }: FocusBarProps) {
  const exit = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.key !== 'Escape' ||
      busy ||
      event.defaultPrevented ||
      event.isComposing ||
      document.querySelector('dialog[open]')
    )
      return;
    event.preventDefault();
    onExit();
  });
  useEffect(() => {
    const handle = (event: KeyboardEvent) => exit(event);
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
  const complete = position === size;
  return (
    <div className="focus-bar">
      <div className="brand" aria-hidden="true">
        <img src="./favicon.svg" alt="" width="32" height="32" />
        Gloss
      </div>
      <div className="set-counter">
        <h1 aria-live="polite">
          {complete ? 'Practice recap' : 'Word ' + (position + 1) + ' of ' + size}
        </h1>
        <div aria-hidden="true">
          {Array.from({ length: size }, (_, i) => (
            <i key={i} className={i < position ? 'finished' : i === position ? 'current' : ''} />
          ))}
        </div>
      </div>
      <button
        className="link-btn"
        disabled={busy}
        onClick={onExit}
        title="Exit focus (Esc)"
        aria-keyshortcuts="Escape"
      >
        <X /> Exit focus
      </button>
    </div>
  );
}

const skillNames = { meaning: 'Meaning', recall: 'Recall', usage: 'In context' };

export function WordResult({ attempts }: { attempts: PracticeAttempt[] }) {
  return (
    <div className="set-evidence">
      {attempts
        .filter((a) => !a.retry)
        .map((attempt) => {
          const skill = drillSkill(attempt.kind);
          const recovered =
            !attempt.correct &&
            attempts.some((a) => a.retry && a.kind === attempt.kind && a.correct);
          const Icon = attempt.correct ? Check : recovered ? RotateCcw : Clock3;
          return (
            <span
              key={skill}
              data-result={attempt.correct ? 'first' : recovered ? 'retry' : 'miss'}
            >
              <Icon aria-hidden="true" />
              {skillNames[skill]}
              {attempt.correct ? (
                <span className="sr-only"> on the first try</span>
              ) : recovered ? (
                ' on retry'
              ) : (
                ' to revisit'
              )}
            </span>
          );
        })}
    </div>
  );
}

export function FocusRecap({
  finished,
  next,
  onContinue,
  onExit,
}: {
  finished: { item: SavedWord; attempts: PracticeAttempt[] }[];
  next?: SavedWord;
  onContinue: (item: SavedWord) => void;
  onExit: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const attempts = finished.flatMap((row) => row.attempts);
  const first = attempts.filter((a) => !a.retry);
  const xp = attempts.reduce((sum, a) => sum + attemptXp(a), 0);
  const earliest = finished
    .map((row) => row.item.srs?.dueAt)
    .filter((date): date is number => date !== undefined)
    .sort((a, b) => a - b)[0];
  return (
    <section className="set-recap" aria-label="Focus results">
      <div>
        <div className="word-origin">
          <CircleCheck /> Set complete
        </div>
        <h2 ref={title} tabIndex={-1}>
          {finished.length} {finished.length === 1 ? 'word' : 'words'} practiced.
        </h2>
        <p className="set-score">
          <strong>
            {first.filter((a) => a.correct).length} of {first.length}
          </strong>{' '}
          right on the first try <b>+{xp} XP</b>
        </p>
        {earliest !== undefined && (
          <p className="set-review">
            <Clock3 /> Next review for this set{' '}
            {new Date(earliest).toLocaleString(undefined, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </p>
        )}
      </div>
      <ol>
        {finished.map(({ item, attempts }) => (
          <li key={item.word}>
            <h3>{item.word}</h3>
            <p>{item.definition}</p>
            <WordResult attempts={attempts} />
          </li>
        ))}
      </ol>
      <div className="focus-actions">
        {next ? (
          <button className="btn primary" onClick={() => onContinue(next)}>
            Start next set <ArrowRight />
          </button>
        ) : (
          <button className="btn primary" onClick={onExit}>
            Back to Today <ArrowRight />
          </button>
        )}
        <Link className="link-btn" to="progress">
          See progress <ArrowRight />
        </Link>
      </div>
    </section>
  );
}
