import { useId, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Lightbulb, Star } from 'lucide-react';
import './recall.css';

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
  describedBy,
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
  describedBy?: string;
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
      aria-describedby={compact ? describedBy : description}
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
