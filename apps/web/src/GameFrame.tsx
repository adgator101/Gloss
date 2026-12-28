import {
  useContext,
  useLayoutEffect,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Flame, Volume2, VolumeX, X } from 'lucide-react';
import type { learningProgress, XpLine } from '@gloss/core';
import { LevelBadge } from '../../../packages/mascot/src/LevelBadge.tsx';
import { Feel } from './feel.ts';
import './practice.css';

export type Mark = 'right' | 'missed' | 'retry' | 'now' | 'next';

export function SoundToggle() {
  const { muted, toggle } = useContext(Feel);
  return (
    <button
      type="button"
      className="btn icon"
      aria-label="Practice sounds"
      aria-pressed={!muted}
      title={muted ? 'Turn sounds on' : 'Turn sounds off'}
      onClick={toggle}
    >
      {muted ? <VolumeX /> : <Volume2 />}
    </button>
  );
}

export function GameFrame({
  title,
  theme,
  marks,
  count,
  xp,
  progress,
  run = 0,
  status,
  busy,
  onClose,
  onKeyDown,
  dialog,
  children,
}: {
  title: string;
  theme: 'recall' | 'builder' | 'typing' | 'cards' | 'match' | 'daily';
  marks: Mark[];
  count: string;
  xp: number;
  progress: ReturnType<typeof learningProgress>;
  run?: number;
  status?: ReactNode;
  busy: boolean;
  onClose: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  dialog: RefObject<HTMLDialogElement | null>;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, [dialog]);
  const done = marks.filter((m) => m !== 'now' && m !== 'next').length;
  return (
    <dialog
      className="practice"
      data-theme={theme}
      ref={dialog}
      aria-label={title}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="practice-inner">
        <header className="practice-header">
          <strong className="practice-title">{title}</strong>
          <div className="marks" aria-hidden="true">
            {marks.map((mark, i) => (
              <i key={i} data-mark={mark} />
            ))}
          </div>
          <progress
            className="sr-only"
            aria-label="Exercises completed"
            value={done}
            max={marks.length || 1}
          />
          {status}
          <span className="practice-count">{count}</span>
          {run >= 2 && (
            <span className="run" key={run} data-hot={run >= 5}>
              <Flame aria-hidden="true" />
              {run}
              <span className="sr-only"> in a row</span>
            </span>
          )}
          <span
            className="xp-meter"
            title={progress.xpToNext + ' XP to level ' + (progress.level + 1)}
          >
            <LevelBadge progress={progress} size={38} />
            <strong className="session-xp">{xp} XP</strong>
            <progress
              aria-label={'Level ' + progress.level + ' experience'}
              value={progress.xpInLevel}
              max={progress.levelSize}
            />
          </span>
          <SoundToggle />
          <button
            type="button"
            className="btn icon"
            aria-label="Exit practice"
            disabled={busy}
            onClick={onClose}
            title="Exit practice. Completed exercises are saved."
          >
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

// Say what each point was for, so XP reads as feedback.
export function Gains({ lines }: { lines: XpLine[] }) {
  if (!lines.length) return null;
  const total = lines.reduce((sum, line) => sum + line.xp, 0);
  return (
    <div className="gains">
      <strong>+{total} XP</strong>
      <ul>
        {lines.map((line, i) => (
          <li key={i} data-reason={line.reason}>
            <span>{line.label}</span> {lines.length > 1 && <b>{line.xp}</b>}
          </li>
        ))}
      </ul>
    </div>
  );
}
