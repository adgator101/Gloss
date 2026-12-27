import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Layers, RotateCcw } from 'lucide-react';
import { DICTIONARY } from '../data/dictionary';
import { computeSM2Next, type FlashcardItem, type SRSRating } from '../data/flashcards';
import type { Wordbook } from './FloatingCard';

const ratings: SRSRating[] = ['again', 'hard', 'good', 'easy'];
const initial = { ease: 2.5, interval: 0, repetitions: 0, lapses: 0 };

export function Remember({
  saved,
  selected,
  openBook,
}: {
  saved: string[];
  selected: string;
  openBook: () => void;
}) {
  const samples = [...new Set([selected, 'opportunity', 'ephemeral', 'twilight'])].slice(0, 3);
  const deck = saved.length ? saved : samples;
  const [reviews, setReviews] = useState<Record<string, FlashcardItem>>({});
  return (
    <section className="remember" id="flashcards">
      <div className="practice wrap">
        <div className="practice-copy">
          <h2>See what sticks.</h2>
          <p>
            Try the flashcards with your saved words. Rate each one to see when Gloss will bring it
            back.
          </p>
          <p>
            The Studio preview adds daily goals, 10 XP per correct answer and a record of words you
            remember on another day. Studio is in development.
          </p>
          <button className="text-link" onClick={openBook}>
            <Bookmark size={17} /> Open wordbook <ArrowRight size={16} />
          </button>
        </div>
        <Study
          key={deck.join()}
          deck={deck}
          sample={!saved.length}
          reviews={reviews}
          update={(key, next) => setReviews({ ...reviews, [key]: next })}
        />
      </div>
    </section>
  );
}

function Study({
  deck,
  sample,
  reviews,
  update,
}: {
  deck: string[];
  sample: boolean;
  reviews: Record<string, FlashcardItem>;
  update: (key: string, state: FlashcardItem) => void;
}) {
  const [card, setCard] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [result, setResult] = useState('');
  const action = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (reveal || result) action.current?.focus({ preventScroll: true });
  }, [reveal, result]);
  const id = deck[card];
  const entry = DICTIONARY[id];
  const state = reviews[id] ?? initial;

  function rate(rating: SRSRating) {
    const { label, intervalDays, ...next } = computeSM2Next(state, rating);
    update(id, { ...next, interval: intervalDays });
    setResult(`Review “${entry.word}” in ${label}`);
    setCard(card + 1);
    setReveal(false);
  }

  function advance() {
    if (entry) setReveal(true);
    else {
      setCard(0);
      setResult('');
    }
  }

  return (
    <div
      className="study"
      onKeyDown={(e) => {
        const rating = ratings[Number(e.key) - 1];
        if (reveal && rating && !e.repeat) rate(rating);
      }}
    >
      <div className="paper" />
      <div className="study-meta">
        <Layers size={18} /> {sample ? 'Sample deck' : 'Wordbook'}
        <span>
          {Math.min(card + 1, deck.length)} / {deck.length}
        </span>
      </div>
      <div className="study-body" aria-live="polite">
        <h3>{entry?.word ?? 'Round complete'}</h3>
        {reveal && <p>{entry.definitions[0].meaning}</p>}
      </div>
      <div className="study-actions">
        {reveal ? (
          <div className="ratings">
            {ratings.map((rating, i) => (
              <button
                key={rating}
                ref={i === 0 ? action : undefined}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => rate(rating)}
              >
                {rating}
                <small>{computeSM2Next(state, rating).label}</small>
              </button>
            ))}
          </div>
        ) : (
          <button className="btn" ref={action} onClick={advance}>
            {entry ? (
              'Show answer'
            ) : (
              <>
                <RotateCcw size={17} /> Start over
              </>
            )}
          </button>
        )}
      </div>
      <p className="result" role="status">
        {result}
      </p>
    </div>
  );
}

type Lookup = { lookup: (word: string) => void };

export function Book({ saved, toggle, lookup }: Wordbook & Lookup) {
  return saved.length ? (
    <ul className="words">
      {saved.map((id) => (
        <li key={id}>
          <button onClick={() => lookup(id)}>{DICTIONARY[id].word}</button>
          <button
            className="icon"
            aria-label={`Remove ${DICTIONARY[id].word}`}
            onClick={() => toggle(id)}
          >
            <Bookmark fill="currentColor" />
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <>
      <p>
        Bookmark a word in a definition to add it to this session’s practice deck. In the extension
        you can keep the original sentence, add notes and tags, and export your words.
      </p>
      <button className="btn small" onClick={() => lookup('opportunity')}>
        Look up “opportunity” <ArrowRight size={16} />
      </button>
    </>
  );
}
