import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
  type FormEvent,
} from 'react';
import {
  ArrowUpRight,
  RotateCw,
  Trash2,
  X,
  Minus,
  Plus,
  Sprout,
  Flower2,
  TreeDeciduous,
  Trees,
  Check,
} from 'lucide-react';
import {
  canBuildSentence,
  formatInterval,
  XP_PER_CORRECT,
  isSafeHttpUrl,
  reviewWordSRS,
  sanitizeWord,
  type SRSRating,
  type SavedWord,
} from '@gloss/core';

import { Trail } from './Trail.tsx';
import { Pip } from './Recall.tsx';
import { DeckArt } from './Games.tsx';
import { Bolt, PuzzleArt } from './Artwork.tsx';

export function Modal({
  title,
  onKeyDown,
  onClose,
  children,
  busy = false,
}: {
  title: string;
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
      className="studio-modal"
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
  { total: 5, label: 'Light', Icon: Sprout },
  { total: 10, label: 'Steady', Icon: Flower2 },
  { total: 15, label: 'Focused', Icon: TreeDeciduous },
  { total: 20, label: 'Intense', Icon: Trees },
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
        <div className="goal-scene">
          <Trail celebrate={valid && remaining <= 0} />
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
                <circle cx="70" cy="70" r="61" fill="#fffefa" stroke="#d6e4d3" strokeWidth="10" />
                <circle
                  cx="70"
                  cy="70"
                  r="61"
                  fill="none"
                  stroke={remaining <= 0 ? '#f0b132' : '#1a856c'}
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
              {goal === 1 ? 'review' : 'reviews'} a day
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
        </div>
        <p role="status">
          {valid
            ? remaining > 0
              ? reviews + ' done today · ' + remaining + ' to go'
              : 'You’ve already reached this goal today!'
            : 'Pick a number from 1 to 200.'}
        </p>
        <div className="pace-options" role="group" aria-label="Daily pace">
          {paces.map(({ total, label, Icon }) => (
            <button
              key={total}
              type="button"
              disabled={busy}
              aria-pressed={goal === total}
              data-initial={current === total || undefined}
              onClick={() => choose(String(total))}
            >
              <Icon />
              <strong>{total}</strong>
              {label}
              {goal === total && <Check className="pace-check" />}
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
          <PuzzleArt />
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

export function Review({
  queue,
  now,
  onRate,
  ...props
}: SaveProps & {
  queue: SavedWord[];
  now: number;
  onRate: (word: SavedWord, rating: SRSRating) => Promise<boolean>;
}) {
  const [index, setIndex] = useState(0);
  const [show, setShow] = useState(false);
  const [results, setResults] = useState<SRSRating[]>([]);
  const earned = results.filter((r) => r !== 'again').length * XP_PER_CORRECT;
  const reveal = useRef<HTMLButtonElement>(null);
  const meaning = useRef<HTMLDivElement>(null);
  const saving = useRef(false);
  const item = queue[index];
  const ratings = ['again', 'hard', 'good', 'easy'] as const;
  useLayoutEffect(() => {
    (show ? meaning.current : reveal.current)?.focus({ preventScroll: true });
  }, [show, index]);

  async function rate(rating: SRSRating) {
    if (!item || saving.current || props.busy) return;
    saving.current = true;
    try {
      if (await onRate(item, rating)) {
        setResults((old) => [...old, rating]);
        setShow(false);
        setIndex(index + 1);
      }
    } finally {
      saving.current = false;
    }
  }

  function shortcut(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.repeat || props.busy || !item)
      return;
    if (event.key === ' ' && event.target === meaning.current) {
      event.preventDefault();
      setShow(false);
      return;
    }
    if (
      event.key === ' ' &&
      !show &&
      event.target !== event.currentTarget.querySelector('header .icon')
    ) {
      event.preventDefault();
      setShow(true);
    }
    const rating = ratings[Number(event.key) - 1];
    if (show && rating) {
      event.preventDefault();
      void rate(rating);
    }
  }

  return (
    <Modal title="Flashcards" {...props} onKeyDown={shortcut}>
      <div className="review">
        {item ? (
          <>
            <div className="review-count">
              <p>
                {index + 1} of {queue.length} words
              </p>
              <strong className="session-xp" key={earned}>
                <Bolt />
                {earned} XP
              </strong>
            </div>
            <progress aria-label="Flashcards reviewed" max={queue.length} value={index} />
            <div className="deck" key={index}>
              {queue.length - index > 1 && <span className="deck-shadow" aria-hidden="true" />}
              {show ? (
                <div className="flash-face back" ref={meaning} tabIndex={-1}>
                  <button
                    className="flip-back"
                    disabled={props.busy}
                    onClick={() => setShow(false)}
                  >
                    <RotateCw /> Flip back
                  </button>
                  <h3>{item.word}</h3>
                  <div className="flash-meaning">
                    <strong>{item.definition}</strong>
                    {(item.contextSentence || item.example) && (
                      <blockquote>“{item.contextSentence || item.example}”</blockquote>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  className="flash-face front"
                  ref={reveal}
                  aria-keyshortcuts="Space"
                  onClick={() => setShow(true)}
                >
                  <DeckArt />
                  <span className="flash-word">{item.word}</span>
                  <span>{[item.phonetic, item.partOfSpeech].filter(Boolean).join(' · ')}</span>
                  <span className="turn-card">
                    <RotateCw />
                    Tap to flip
                  </span>
                </button>
              )}
            </div>
            {props.error && <p role="alert">{props.error}</p>}
            {show ? (
              <>
                <p>How well did you remember it?</p>
                <div className="ratings">
                  {ratings.map((rating, i) => (
                    <button
                      className="btn"
                      disabled={props.busy}
                      key={rating}
                      onClick={() => void rate(rating)}
                      aria-keyshortcuts={String(i + 1)}
                    >
                      {rating}
                      <small>
                        {item.srs && item.srs.dueAt > now && rating !== 'again'
                          ? 'On time'
                          : formatInterval(reviewWordSRS(item.srs, rating).interval)}
                      </small>
                    </button>
                  ))}
                </div>
                <small className="shortcut-hint">Press 1–4 to rate this card</small>
              </>
            ) : (
              <>
                <button
                  className="btn primary"
                  aria-keyshortcuts="Space"
                  onClick={() => setShow(true)}
                >
                  Reveal meaning
                </button>
                <small className="shortcut-hint">Press Space to reveal</small>
              </>
            )}
          </>
        ) : (
          <div className="review-complete">
            <Pip mood={earned ? 'happy' : 'ready'} />
            <h3>Session complete</h3>
            <div className="deck-stats">
              {ratings.map((rating) => (
                <div key={rating}>
                  <strong>{results.filter((r) => r === rating).length}</strong>
                  {rating}
                </div>
              ))}
            </div>
            <strong className="session-xp">
              <Bolt />+{earned} XP
            </strong>
            <p>
              You reviewed {index} {index === 1 ? 'word' : 'words'}. Your next reviews are
              scheduled.
            </p>
            <button className="btn primary" ref={reveal} onClick={props.onClose}>
              Done
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
