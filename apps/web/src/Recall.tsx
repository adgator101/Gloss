import { useContext, useId, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Lightbulb, Star } from 'lucide-react';
import { PipLevel, rankIndex } from './rank.ts';
import './recall.css';

// Pip is a little coral bookmark living inside the learner's dictionary.
export function Pip({
  mood = 'ready',
  level,
}: {
  mood?: 'ready' | 'happy' | 'retry' | 'thinking';
  // Preview another rank. Otherwise Pip wears what the learner has earned.
  level?: number;
}) {
  const own = useContext(PipLevel);
  const rank = rankIndex(level ?? own);
  const cover = rank >= 6 ? '#e8a512' : '#2f55e0';
  const happy = mood === 'happy',
    retry = mood === 'retry';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 144 126"
      fill="none"
      stroke="#1b1d3f"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
      className={'pip pip-' + mood}
    >
      <ellipse cx="72" cy="115" rx="50" ry="5" stroke="none" fill="#1b1d3f" opacity=".1" />
      <g className="pip-bounce">
        <g className="pip-head">
          <path d="M37 89V47C37 22 53 13 72 13s35 9 35 34v42L72 76z" fill="#ff8465" />
          <path d="M44 39q3-16 23-19" stroke="#ffc4b2" strokeWidth="5" />

          <g fill="#e0452b" stroke="none">
            <ellipse cx="49" cy="56" rx="6" ry="3.5" />
            <ellipse cx="95" cy="56" rx="6" ry="3.5" />
          </g>
          {happy ? (
            <path d="M51 47q6-12 12 0m18 0q6-12 12 0" strokeWidth="4" />
          ) : (
            <g className="pip-eyes" fill="#1b1d3f" stroke="none">
              <ellipse cx="57" cy="45" rx="4.4" ry="6.3" />
              <ellipse cx="87" cy="45" rx="4.4" ry="6.3" />
              <g fill="white">
                <circle cx="58" cy="42" r="1.6" />
                <circle cx="88" cy="42" r="1.6" />
              </g>
            </g>
          )}
          {happy ? (
            <>
              <path d="M63 53h18q-2 19-16 7z" fill="#1b1d3f" />
              <path d="M67 59q5-4 11 0q-5 7-11 0" stroke="none" fill="#fc9676" />
            </>
          ) : retry ? (
            <path d="M68 56q4 1 8-1M51 35l10-3M83 32l8 3" />
          ) : (
            <path d="M66 53q6 8 12 0" />
          )}
          {rank >= 1 && (
            <g strokeWidth="2.6">
              <circle cx="57" cy="45" r="10.5" fill="#ffffff40" />
              <circle cx="87" cy="45" r="10.5" fill="#ffffff40" />
              <path d="M67.5 44q4.5-3 9 0M46.5 43l-8-2M97.5 43l8-2" />
            </g>
          )}
          {rank >= 5 && (
            <path d="M37 64q35 12 70 0v10q-35 12-70 0z" fill="#0c7d56" strokeWidth="2.6" />
          )}
          {rank >= 3 && rank < 5 && (
            <path d="M72 70l-13-7v14zM72 70l13-7v14z" fill="#cf3a20" strokeWidth="2.6" />
          )}
          {rank >= 4 && rank < 7 && (
            <>
              <path d="M36 27q4-22 40-21 32 2 33 16-32-7-73 5z" fill="#a13d93" />
              <path d="M75 6l3-6" />
            </>
          )}
          {rank >= 7 && (
            <path
              d="M46 22l-5-22 17 11 14-15 14 15 17-11-5 22q-26-8-52 0z"
              fill="#ffc233"
              strokeWidth="2.8"
            />
          )}
          {rank >= 2 && (
            <g transform="rotate(24 108 30)" strokeWidth="2.4">
              <path d="M104 10h8v30l-4 8-4-8z" fill="#ffc233" />
              <path d="M104 10h8v6h-8z" fill="#ff8465" />
            </g>
          )}
        </g>
        <path d="M12 65q31-1 60 14 29-15 60-14l-6 42q-27-3-54 7-27-10-54-7z" fill={cover} />
        <path d="M18 58q29 2 54 17 25-15 54-17l-1 9q-29 2-53 15-24-13-53-15z" fill="#fffdf1" />
        <path d="M72 79v33m-6-29v23m12-23v23" stroke="#1b1d3f" strokeWidth="2" />
        <path
          d="M24 96q16 0 34 7m28 0q16-7 34-7"
          stroke={rank >= 6 ? '#ffe08a' : '#8ea6f5'}
          strokeWidth="2"
        />
        <path d="m44 75 3 8 7 4-7 1-3 7-3-8-7-4 7-1z" stroke="none" fill="#ffda81" />
        <path
          d="M17 73q-15-1-10 14 2 8 11 7 9-1 7-12-1-7-8-9Zm110 0q15-1 10 14-2 8-11 7-9-1-7-12 1-7 8-9Z"
          fill="#ff8465"
        />
        <path d="m96 72-1 19 6-6 5 2 2-19" fill="#ffc233" strokeWidth="2" />
      </g>
      {retry ? (
        <path d="M119 24c0-13 17-9 11 0-4 4-6 3-6 8m0 6v.5" />
      ) : (
        <g stroke="none" fill="#fff" className="pip-spark">
          <path d="m21 21 3.3 9.7L34 34l-9.7 3.3L21 47l-3.3-9.7L8 34l9.7-3.3zM120 6l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM132 33l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        </g>
      )}
    </svg>
  );
}

export function Stars({ earned, goal }: { earned: number; goal: number }) {
  return (
    <span className="recall-stars" role="img" aria-label={earned + ' of ' + goal + ' stars'}>
      {Array.from({ length: goal }, (_, i) => (
        <Star aria-hidden="true" key={i} className={i < earned ? 'lit' : ''} />
      ))}
    </span>
  );
}

export function RecallField({
  expected,
  value,
  update,
  disabled,
  label,
  entry,
  compact = false,
  feedback,
  onHint,
}: {
  expected: string;
  value: string;
  update: (value: string) => void;
  disabled: boolean;
  label: string;
  entry?: RefObject<HTMLInputElement | null>;
  feedback?: boolean;
  compact?: boolean;
  onHint?: () => void;
}) {
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState([0, 0]);
  const fallback = useRef<HTMLInputElement>(null);
  const field = entry ?? fallback;
  const description = useId();
  const simple = /^[a-zA-Z]{2,12}$/.test(expected);
  const slots = simple && /^[a-zA-Z]*$/.test(value) && value.length <= expected.length;
  const reviewed = feedback !== undefined;
  const letters = expected.split('');
  const input = (
    <input
      ref={field}
      aria-label={label}
      aria-describedby={compact ? undefined : description}
      className="recall-field"
      value={value}
      onChange={(event) => update(event.target.value)}
      onSelect={(event) =>
        setSelection([
          event.currentTarget.selectionStart ?? 0,
          event.currentTarget.selectionEnd ?? 0,
        ])
      }
      disabled={disabled}
      placeholder="Your word or phrase"
      maxLength={200}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
    />
  );
  if (reviewed && !simple) return null;
  return (
    <div
      className="recall-play"
      style={{ '--letters': simple ? Math.max(4, letters.length) : 7 } as CSSProperties}
    >
      <div
        className={
          'spell-board' + (slots || reviewed ? ' slotted' : '') + (reviewed ? ' judged' : '')
        }
      >
        {!reviewed && input}
        {(slots || reviewed) && (
          <div className="letter-tray" aria-hidden="true">
            {letters.map((letter, i) => {
              const typed = value[i];
              const same = typed?.toLowerCase() === letter.toLowerCase();
              const state = reviewed
                ? same
                  ? 'matched'
                  : 'changed'
                : selection[0] === i
                  ? 'current'
                  : i > selection[0] && i < selection[1]
                    ? 'selected'
                    : '';
              return (
                <span
                  key={i}
                  className={'letter ' + state + (typed ? ' filled' : '')}
                  onPointerDown={(e) => {
                    if (reviewed || !field.current) return;
                    e.preventDefault();
                    field.current.focus();
                    const cursor = Math.min(i, value.length);
                    field.current.setSelectionRange(cursor, cursor + (typed ? 1 : 0));
                  }}
                >
                  <span key={reviewed ? 'answer' : typed}>{reviewed ? letter : typed}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>
      {!reviewed && !compact && (
        <div className="spell-tools">
          <span id={description} aria-live="polite">
            {hint
              ? 'Starts with “' + expected[0].toUpperCase() + '”'
              : simple
                ? expected.length + ' letters'
                : 'Type the word or phrase'}
          </span>
          {simple && expected.length > 2 && !hint && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setHint(true);
                onHint?.();
                field.current?.focus();
              }}
            >
              <Lightbulb />
              First letter
            </button>
          )}
        </div>
      )}
    </div>
  );
}
