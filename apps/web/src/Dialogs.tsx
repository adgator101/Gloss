import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
  type FormEvent,
} from 'react';
import { ArrowUpRight, Trash2, X, Minus, Plus } from 'lucide-react';
import { canBuildSentence, isSafeHttpUrl, sanitizeWord, type SavedWord } from '@gloss/core';

export function Modal({
  title,
  onKeyDown,
  onClose,
  children,
  busy = false,
  className = '',
  cloth,
}: {
  title: string;
  className?: string;
  cloth?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    node.querySelector<HTMLElement>('[data-initial]')?.focus({ preventScroll: true });
    return () => node.close();
  }, []);
  return (
    <dialog
      className={'studio-modal ' + className}
      data-cloth={cloth}
      onKeyDown={onKeyDown}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="btn icon"
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

const paces = [
  { total: 5, label: 'Light' },
  { total: 10, label: 'Steady' },
  { total: 15, label: 'Focused' },
  { total: 20, label: 'Intense' },
];
export function GoalPicker({
  current,
  reviews,
  save,
  onClose,
  busy,
  error,
}: SaveProps & { current: number; reviews: number; save: (goal: number) => void }) {
  const [choice, choose] = useState(String(current));
  const goal = Number(choice);
  const valid = Number.isInteger(goal) && goal > 0 && goal <= 200;
  const remaining = goal - reviews;
  return (
    <Modal title="Daily goal" busy={busy} onClose={onClose}>
      <form
        className="pick-pace"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) save(goal);
        }}
      >
        <div className="step-goal">
          <button
            type="button"
            aria-label="One fewer review"
            disabled={busy || goal <= 1}
            onClick={() => choose(String(Math.max(1, goal - 1)))}
          >
            <Minus />
          </button>
          <label>
            <svg viewBox="0 0 140 140" aria-hidden="true">
              <circle cx="70" cy="70" r="61" fill="#fffefa" stroke="#1b1d3f26" strokeWidth="10" />
              <circle
                cx="70"
                cy="70"
                r="61"
                fill="none"
                stroke={'var(--ink)'}
                strokeLinecap="round"
                strokeWidth="10"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={valid ? 100 - Math.min(100, (100 * reviews) / goal) : 100}
                transform="rotate(-90 70 70)"
              />
            </svg>
            <input
              data-initial={!paces.some((p) => p.total === current) || undefined}
              aria-label="Reviews per day"
              type="number"
              min="1"
              max="200"
              required
              value={choice}
              onFocus={(e) => e.target.select()}
              onChange={(e) => choose(e.target.value)}
              disabled={busy}
            />
            <span>{goal === 1 ? 'review' : 'reviews'} a day</span>
          </label>
          <button
            type="button"
            aria-label="One more review"
            disabled={busy || goal >= 200}
            onClick={() => choose(String(goal + 1))}
          >
            <Plus />
          </button>
        </div>
        <p role="status">
          {valid
            ? remaining > 0
              ? reviews + ' done today, ' + remaining + ' to go'
              : 'You’ve already reached this goal today!'
            : 'Pick a number from 1 to 200.'}
        </p>
        <div className="pace-options" role="group" aria-label="Daily pace">
          {paces.map(({ total, label }) => (
            <button
              key={total}
              type="button"
              disabled={busy}
              aria-pressed={goal === total}
              data-initial={current === total || undefined}
              onClick={() => choose(String(total))}
            >
              <strong>{total}</strong>
              {label}
            </button>
          ))}
        </div>

        <p className="goal-rule">
          Every answer counts toward your goal. One lookup or review keeps your streak going.
        </p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="btn primary" disabled={busy || !valid}>
          Save goal
        </button>
      </form>
    </Modal>
  );
}

interface SaveProps {
  onClose: () => void;
  busy: boolean;
  error: string;
}

export function SentenceSetup({
  words,
  draft,
  onSave,
  ...props
}: SaveProps & { words: SavedWord[]; draft?: string; onSave: (word: SavedWord) => void }) {
  const [index, setIndex] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const item = words[index];
  const input = useRef<HTMLTextAreaElement>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contextSentence = input.current!.value.trim();
    const next = { ...item, contextSentence, updatedAt: Date.now() };
    if (!canBuildSentence({ ...next, example: undefined })) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    onSave(next);
  }
  return (
    <Modal title="Sentence builder" {...props}>
      <form className="editor" onSubmit={submit}>
        <div className="sentence-intro">
          <p>Write a sentence about something you know. Then rebuild it from shuffled words.</p>
        </div>
        {words.length > 1 && (
          <label>
            Choose a word
            <select
              value={index}
              onChange={(event) => {
                setIndex(Number(event.target.value));
                setInvalid(false);
              }}
            >
              {words.map((word, i) => (
                <option key={word.word} value={i}>
                  {word.word}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          <strong>{item.word}</strong> · {item.definition}
        </p>
        <label>
          Context sentence
          <textarea
            key={item.word}
            required
            ref={input}
            rows={3}
            maxLength={Math.max(500, item.contextSentence?.length ?? 0)}
            defaultValue={draft ?? item.contextSentence}
            aria-invalid={invalid}
            aria-describedby="sentence-hint"
            onChange={() => setInvalid(false)}
          />
        </label>
        <p id="sentence-hint" role={invalid ? 'alert' : undefined}>
          Use “{item.word}” in a sentence of 3–18 words, up to 500 characters.
          {draft && ' Saving keeps this sentence with your word in the wordbook.'}
          {item.contextSentence && ' Saving replaces the previous context for this word.'}
        </p>
        {props.error && <p role="alert">{props.error}</p>}
        <button type="submit" className="btn primary" disabled={props.busy}>
          Save and practice
        </button>
      </form>
    </Modal>
  );
}

export function WordEditor({
  item,
  onSave,
  ...props
}: SaveProps & {
  item?: SavedWord;
  onSave: (word: SavedWord, remove?: boolean) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const wordInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    wordInput.current?.focus();
  }, []);
  const [validation, setValidation] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const word = item?.word ?? sanitizeWord(field('word'));
    if (!word || !field('definition')) {
      setValidation('Enter a word and its definition.');
      return;
    }
    const now = Date.now();
    onSave({
      ...item,
      word,
      phonetic: item?.phonetic ?? null,
      savedAt: item?.savedAt ?? now,
      updatedAt: now,
      partOfSpeech: field('partOfSpeech'),
      definition: field('definition'),
      contextSentence: field('context') || undefined,
      notes: field('notes') || undefined,
      tags: [
        ...new Set(
          field('tags')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
    });
  }
  return (
    <Modal title={item ? item.word : 'Add a word'} {...props}>
      <form onSubmit={submit} className="editor">
        {item?.phonetic && <p>{item.phonetic}</p>}
        {!item && (
          <label>
            Word or phrase
            <input ref={wordInput} name="word" required maxLength={120} placeholder="e.g. lucid" />
          </label>
        )}
        <label>
          Definition
          <textarea name="definition" defaultValue={item?.definition} rows={2} required />
        </label>
        {item?.example && <blockquote>{item.example}</blockquote>}
        <label>
          <span>
            Context sentence <small>Optional</small>
          </span>
          <textarea
            name="context"
            rows={2}
            defaultValue={item?.contextSentence}
            placeholder="Where did you see it?"
          />
        </label>
        {item?.sourceUrl && isSafeHttpUrl(item.sourceUrl) && (
          <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">
            {item.sourceTitle || new URL(item.sourceUrl).hostname} <ArrowUpRight />
          </a>
        )}
        <details className="word-details" open={Boolean(item?.tags?.length || item?.notes)}>
          <summary>Part of speech, tags and notes</summary>
          <label>
            Part of speech
            <input
              name="partOfSpeech"
              defaultValue={item?.partOfSpeech}
              placeholder="e.g. adjective"
            />
          </label>
          <label>
            Tags
            <input
              name="tags"
              defaultValue={item?.tags?.join(', ')}
              placeholder="Books, Work, Movies"
            />
          </label>
          <label>
            Notes
            <textarea name="notes" defaultValue={item?.notes} rows={2} />
          </label>
        </details>
        {(validation || props.error) && <p role="alert">{validation || props.error}</p>}
        <footer>
          {item && (
            <button
              className="btn danger"
              type="button"
              disabled={props.busy}
              onClick={() => (confirm ? onSave(item, true) : setConfirm(true))}
            >
              <Trash2 />
              {confirm ? 'Confirm removal' : 'Remove'}
            </button>
          )}
          <button type="submit" className="btn primary" disabled={props.busy}>
            {item ? 'Save changes' : 'Save word'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
