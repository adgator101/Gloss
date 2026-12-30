import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { canBuildSentence, MATCH_MIN } from '@gloss/core';
import type { DashboardProps } from './MorePractice.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './games.css';

export type GameActions = { review: () => void; addSentence: () => void; match: () => void };

const count = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');

export function Games({
  review,
  addSentence,
  match,
  words,
  overview,
  busy,
  start,
  activity,
}: GameActions &
  Pick<DashboardProps, 'words' | 'busy' | 'start' | 'overview'> & {
    activity: ReturnType<typeof useWordProgress>;
  }) {
  const cards = Math.min(10, overview.due || words.length);
  const sentences = useMemo(() => {
    let count = 0;
    for (const word of words) {
      if (canBuildSentence(word) && ++count === 8) break;
    }
    return count;
  }, [words]);
  const best = activity.records.match;
  const empty = !words.length;
  const ready = empty || words.length >= MATCH_MIN;
  const games = [
    {
      id: 'builder',
      name: 'Sentence builder',
      note: empty
        ? 'Rebuild a sentence'
        : sentences
          ? count(sentences, 'sentence')
          : 'Add a sentence first',
      play: () => (empty || sentences ? start('builder') : addSentence()),
      art: (
        <>
          <path d="M5 27h22" strokeWidth="3" />
          <path d="M6 15h8v8H6zM16 15h10v8H16zM12 5h9v7h-9z" fill="currentColor" stroke="none" />
        </>
      ),
    },
    {
      id: 'match',
      name: 'Match',
      note: empty
        ? 'Race the clock'
        : !ready
          ? 'Save ' + MATCH_MIN + ' words to play'
          : best
            ? 'Best time ' + (best.ms / 1000).toFixed(1) + ' s'
            : count(Math.min(6, words.length), 'pair') + ' · timed',
      play: match,
      off: !ready,
      art: (
        <>
          <path d="M4 6h9v7H4zM19 19h9v7h-9z" fill="currentColor" stroke="none" />
          <path d="M19 6h9v7h-9zM4 19h9v7H4zM13 9.5l6 13" strokeWidth="2.5" />
        </>
      ),
    },
    {
      id: 'cards',
      name: 'Flashcards',
      note: empty ? 'Flip and review' : count(cards, 'card'),
      play: review,
      art: (
        <>
          <path d="M9 8l14-3 4 17-14 3z" strokeWidth="2.5" />
          <path d="M5 11h14v16H5z" fill="currentColor" stroke="none" />
        </>
      ),
    },
    {
      id: 'typing',
      name: 'Typing recall',
      note: empty ? 'Type from memory' : count(Math.min(8, words.length), 'word'),
      play: () => start('typing'),
      art: (
        <>
          <path d="M4 9h7v13H4zM13 9h7v13h-7z" fill="currentColor" stroke="none" />
          <path d="M23 9h5v13h-5" strokeWidth="2.5" />
        </>
      ),
    },
  ];
  return (
    <section className="card games" aria-label="Practice games">
      <div className="games-title">
        <h2>Play</h2>
        {empty && <p id="games-starters">Playing adds 5 starter words to your wordbook.</p>}
      </div>
      <div className="game-grid">
        {games.map(({ id, name, note, play, art, off }) => (
          <button
            key={id}
            data-game={id}
            aria-describedby={empty ? 'games-starters' : undefined}
            onClick={play}
            disabled={busy || off}
          >
            <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor">
              {art}
            </svg>
            <span>
              <strong>{name}</strong>
              <small>{note}</small>
            </span>
            <ArrowUpRight aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}
