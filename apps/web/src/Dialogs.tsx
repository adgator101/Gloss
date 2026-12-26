import { useLayoutEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { ArrowUpRight, Trash2, X } from 'lucide-react';
import {
  formatInterval,
  isSafeHttpUrl,
  reviewWordSRS,
  sanitizeWord,
  type SRSRating,
  type SavedWord,
} from '@gloss/core';

export function Modal({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="studio-modal"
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

interface SaveProps {
  onClose: () => void;
  busy: boolean;
  error: string;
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
            <input name="word" required maxLength={120} placeholder="e.g. lucid" />
          </label>
        )}
        <label>
          Part of speech
          <input
            name="partOfSpeech"
            defaultValue={item?.partOfSpeech}
            placeholder="e.g. adjective"
          />
        </label>
        <label>
          Definition
          <textarea name="definition" defaultValue={item?.definition} rows={2} required />
        </label>
        {item?.example && <blockquote>{item.example}</blockquote>}
        <label>
          Context sentence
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
  onRate,
  ...props
}: SaveProps & {
  queue: SavedWord[];
  onRate: (word: SavedWord, rating: SRSRating) => Promise<boolean>;
}) {
  const [index, setIndex] = useState(0);
  const [show, setShow] = useState(false);
  const item = queue[index];
  async function rate(rating: SRSRating) {
    if (await onRate(item, rating)) {
      setShow(false);
      setIndex(index + 1);
    }
  }
  return (
    <Modal title="Daily review" {...props}>
      <div className="review">
        {item ? (
          <>
            <p>
              {index + 1} of {queue.length} words
            </p>
            <h3>{item.word}</h3>
            <p>{[item.phonetic, item.partOfSpeech].filter(Boolean).join(' · ')}</p>
            {show ? (
              <>
                <strong>{item.definition}</strong>
                {(item.contextSentence || item.example) && (
                  <blockquote>{item.contextSentence || item.example}</blockquote>
                )}
                {props.error && <p role="alert">{props.error}</p>}
                <div className="ratings">
                  {(['again', 'hard', 'good', 'easy'] as const).map((rating) => (
                    <button
                      className="btn"
                      disabled={props.busy}
                      key={rating}
                      onClick={() => void rate(rating)}
                    >
                      {rating}
                      <small>{formatInterval(reviewWordSRS(item.srs, rating).interval)}</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button className="btn primary" onClick={() => setShow(true)}>
                Reveal meaning
              </button>
            )}
          </>
        ) : (
          <>
            <h3>Session complete</h3>
            <p>
              You reviewed {index} {index === 1 ? 'word' : 'words'}. Your next reviews are
              scheduled.
            </p>
            <button className="btn primary" onClick={props.onClose}>
              Back to collection
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
