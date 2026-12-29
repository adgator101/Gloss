import { UserError } from '@gloss/core/errors';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { RotateCw } from 'lucide-react';
import {
  attemptXp,
  describeInterval,
  formatInterval,
  scheduleReview,
  type learningProgress,
  type PracticeSession,
  type SavedWord,
  type SRSRating,
  type XpLine,
} from '@gloss/core';
import { recordCard, type Library } from './library.ts';
import { GameFrame } from './GameFrame.tsx';
import { RoundSummary } from './RoundSummary.tsx';
import { Sentence } from './Focus.tsx';
import { Speak } from './Speak.tsx';
import { clothFor } from './books.ts';
import { play } from './sound.ts';

const ratings = ['again', 'hard', 'good', 'easy'] as const;
const THROW = 110;
const ratingLabel = (rating: SRSRating) => rating[0].toUpperCase() + rating.slice(1);
type FailedRating = { rating: SRSRating; ms: number; problem: UserError };

export function Cards({
  queue,
  words,
  progress,
  onClose,
  onUpdate,
  again,
}: {
  queue: SavedWord[];
  words: SavedWord[];
  progress: ReturnType<typeof learningProgress>;
  onClose: () => void;
  onUpdate: (library: Library, sessions: PracticeSession[]) => void;
  again: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reveal = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const saving = useRef(false);
  const shownAt = useRef(0);
  const press = useRef<number | undefined>(undefined);
  const [cards] = useState(queue);
  const [startProgress] = useState(progress);
  const [now] = useState(Date.now);
  const [index, setIndex] = useState(0);
  const [show, setShow] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [offset, setOffset] = useState(0);
  const [session, setSession] = useState<PracticeSession>(() => ({
    id: crypto.randomUUID(),
    mode: 'cards',
    startedAt: Date.now(),
    attempts: [],
  }));
  const [gains, setGains] = useState<XpLine[]>([]);
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<FailedRating>();
  const recovery = useRef<HTMLButtonElement>(null);
  const item = cards[index];
  const xp = session.attempts.reduce((sum, a) => sum + attemptXp(a), 0);

  useLayoutEffect(() => {
    if (failed) recovery.current?.focus();
    else (show ? back.current : reveal.current)?.focus({ preventScroll: true });
  }, [show, index, failed]);
  useEffect(() => {
    shownAt.current = performance.now();
  }, [index]);

  function flip(next: boolean) {
    if (busy || failed) return;
    play('flip');
    setFlipped(true);
    setShow(next);
  }
  async function rate(rating: SRSRating, ms = performance.now() - shownAt.current) {
    if (!item || saving.current) return;
    saving.current = true;
    setBusy(true);
    press.current = undefined;
    setOffset(0);
    try {
      const result = await recordCard(session, item, rating, ms);
      setFailed(undefined);
      onUpdate(result.library, result.sessions);
      const next = result.library.savedWords.find((w) => w.word === item.word)?.srs;
      play(rating === 'again' ? 'wrong' : 'right');
      setLast(
        item.word +
          (rating === 'again'
            ? ' comes back in 10 minutes'
            : ' is good for ' + describeInterval(next?.interval ?? 0)),
      );
      setSession(result.session);
      setGains((lines) => [...lines, ...result.xp]);
      setFlipped(false);
      setShow(false);
      setIndex(index + 1);
    } catch (cause) {
      setFailed({
        rating,
        ms,
        problem:
          cause instanceof UserError
            ? cause
            : new UserError('Gloss couldn’t confirm the save. Try again.', 'unavailable'),
      });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function shortcut(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.repeat || busy || failed || !item)
      return;
    const inHeader = (event.target as HTMLElement).closest('header');
    if (event.key === ' ' && !inHeader && (!show || event.target === back.current)) {
      event.preventDefault();
      flip(!show);
    }
    const rating = ratings[Number(event.key) - 1];
    if (show && rating) {
      event.preventDefault();
      void rate(rating);
    }
  }

  return (
    <GameFrame
      dialog={dialog}
      progress={progress}
      title="Flashcards"
      theme="cards"
      marks={cards.map((_, i) => {
        const attempt = session.attempts[i];
        return attempt ? (attempt.correct ? 'right' : 'missed') : i === index ? 'now' : 'next';
      })}
      count={Math.min(index + 1, cards.length) + ' of ' + cards.length}
      xp={xp}
      busy={busy}
      onClose={onClose}
      onKeyDown={shortcut}
    >
      {item ? (
        <div className="deck-stage">
          <div
            className="deck"
            key={index}
            data-lean={offset > THROW ? 'good' : offset < -THROW ? 'again' : undefined}
          >
            {cards.length - index > 2 && <span className="deck-under two" aria-hidden="true" />}
            {cards.length - index > 1 && <span className="deck-under" aria-hidden="true" />}
            {show ? (
              <div
                className="card-face back"
                key="back"
                ref={back}
                tabIndex={-1}
                data-cloth={clothFor(item)}
                style={
                  offset
                    ? { transform: `translateX(${offset}px) rotate(${offset / 22}deg)` }
                    : undefined
                }
                onPointerDown={(e) => {
                  if (busy || failed || e.button || (e.target as HTMLElement).closest('button'))
                    return;
                  press.current = e.clientX;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (press.current !== undefined) setOffset(e.clientX - press.current);
                }}
                onPointerUp={() => {
                  if (press.current === undefined) return;
                  press.current = undefined;
                  if (Math.abs(offset) > THROW) void rate(offset > 0 ? 'good' : 'again');
                  else setOffset(0);
                }}
                onPointerCancel={() => {
                  press.current = undefined;
                  setOffset(0);
                }}
              >
                <div className="card-tools">
                  <Speak text={item.word} label="Hear pronunciation" />
                  <button
                    className="flip-back"
                    disabled={busy || !!failed}
                    onClick={() => flip(false)}
                  >
                    <RotateCw /> Flip back
                  </button>
                </div>
                <h3>{item.word}</h3>
                <p>{item.definition}</p>
                {(item.contextSentence || item.example) && (
                  <Sentence word={item.word} text={(item.contextSentence || item.example)!} />
                )}
              </div>
            ) : (
              <button
                className={'card-face front' + (flipped ? ' returned' : '')}
                key="front"
                ref={reveal}
                data-cloth={clothFor(item)}
                aria-keyshortcuts="Space"
                onClick={() => flip(true)}
              >
                <span className="card-word">{item.word}</span>
                <span className="card-part">
                  {[item.partOfSpeech, item.phonetic].filter(Boolean).join('  ')}
                </span>
                <span className="turn-card">Tap to flip</span>
              </button>
            )}
          </div>
          <div className="deck-controls">
            {busy ? (
              <p role="status">Saving rating…</p>
            ) : failed ? (
              <div className="save-problem" role="alert">
                <div>
                  <strong>Couldn’t confirm “{ratingLabel(failed.rating)}”</strong>
                  <p>{failed.problem.message}</p>
                  {failed.problem.reference && <small>Reference {failed.problem.reference}</small>}
                </div>
                <button
                  ref={recovery}
                  className="btn"
                  onClick={() =>
                    failed.problem.retryable ? void rate(failed.rating, failed.ms) : onClose()
                  }
                >
                  {failed.problem.retryable ? 'Retry save' : 'Close deck'}
                </button>
              </div>
            ) : show ? (
              <>
                <p>How well did you remember it?</p>
                <div className="ratings">
                  {ratings.map((rating, i) => (
                    <button
                      disabled={busy}
                      key={rating}
                      data-rating={rating}
                      onClick={() => void rate(rating)}
                      aria-keyshortcuts={String(i + 1)}
                    >
                      {ratingLabel(rating)}
                      <small>
                        {item.srs && item.srs.dueAt > now && rating !== 'again'
                          ? 'on time'
                          : formatInterval(scheduleReview(item.srs, rating, now).interval)}
                      </small>
                    </button>
                  ))}
                </div>
                <small>
                  Drag the card right if you knew it, left if not. Every rating counts toward your
                  goal.
                </small>
              </>
            ) : (
              <>
                <p role="status">{last || 'Say the meaning to yourself first.'}</p>
                <button
                  className="btn"
                  aria-keyshortcuts="Space"
                  disabled={busy}
                  onClick={() => flip(true)}
                >
                  Reveal meaning
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <RoundSummary
          title="Session complete"
          session={session}
          before={cards}
          words={words}
          gains={gains}
          progress={progress}
          start={startProgress}
          note={
            <div className="deck-stats">
              {ratings.map((rating) => (
                <span key={rating} data-rating={rating}>
                  <b>{session.attempts.filter((a) => a.rating === rating).length}</b> {rating}
                </span>
              ))}
            </div>
          }
        >
          <button className="btn" onClick={again}>
            Another deck
          </button>
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </RoundSummary>
      )}
    </GameFrame>
  );
}
