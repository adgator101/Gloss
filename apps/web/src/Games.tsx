import { ArrowRight } from 'lucide-react';
import { canBuildSentence, getDueWords } from '@gloss/core';
import type { DashboardProps } from './Dashboard.tsx';
import './games.css';

export function DeckArt() {
  return (
    <svg
      className="game-art"
      viewBox="0 0 100 84"
      aria-hidden="true"
      stroke="#1d524b"
      strokeWidth="2.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g transform="rotate(-16 46 44)">
        <rect x="11" y="11" width="55" height="60" rx="7" fill="#75bda5" />
        <rect x="17" y="17" width="43" height="48" rx="4" fill="#aeebd4" />
      </g>
      <g transform="rotate(12 55 42)">
        <rect x="28" y="10" width="55" height="66" rx="7" fill="#fcfff5" />
        <path d="M55 20l5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2Z" fill="#ffcc58" />
        <path d="M40 60h30m-23 6h17" />
      </g>
      <path d="M77 9l3-6m6 11 7-5m-3 13h6" stroke="#ba6c21" strokeWidth="3" />
    </svg>
  );
}

export function TileArt() {
  return (
    <svg
      className="game-art"
      viewBox="0 0 104 82"
      aria-hidden="true"
      stroke="#254468"
      strokeWidth="2.4"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g transform="rotate(-6 53 44)">
        <rect x="5" y="38" width="29" height="32" rx="6" fill="#95bcea" />
        <rect x="5" y="34" width="29" height="31" rx="6" fill="#fffdf6" />
        <rect x="39" y="38" width="22" height="32" rx="6" fill="#d59945" />
        <rect x="39" y="34" width="22" height="31" rx="6" fill="#ffcc5b" />
        <path d="M13 56l6-13 6 13m-10-4h8m24-9v12h7" strokeWidth="3" />
        <rect
          x="66"
          y="35"
          width="32"
          height="34"
          fill="none"
          rx="6"
          strokeDasharray="3 6"
          stroke="#7497bc"
        />
      </g>
      <g transform="rotate(13 70 22)">
        <rect x="60" y="6" width="29" height="31" rx="6" fill="#7ca8da" />
        <rect x="60" y="2" width="29" height="31" rx="6" fill="#d8ecff" />
        <path d="M79 11h-9v14h9m-9-7h8" strokeWidth="3" />
      </g>
      <path d="M27 24Q29 7 50 11m-6-6 7 6-8 6" fill="none" stroke="#3970aa" strokeWidth="3" />
    </svg>
  );
}

export type GameActions = { review: () => void; addSentence: () => void };
export function Games({
  review,
  addSentence,
  words,
  now,
  busy,
  start,
}: GameActions & Pick<DashboardProps, 'words' | 'busy' | 'start'> & { now: number }) {
  const count = Math.min(10, getDueWords(words, now).length || words.length);
  const sentences = Math.min(8, words.filter(canBuildSentence).length);
  return (
    <section className="play-modes" aria-label="Practice games">
      <button className="launch-deck" onClick={review} disabled={busy}>
        <DeckArt />
        <span>
          <strong>Flashcards</strong>
          <span>
            {count
              ? 'Flip and rate ' + count + (count === 1 ? ' card' : ' cards')
              : 'Add 5 starters and flip'}
          </span>
        </span>
        <ArrowRight />
      </button>
      <button
        className="launch-builder"
        onClick={() => (!words.length || sentences ? start('builder') : addSentence())}
        disabled={busy}
      >
        <TileArt />
        <span>
          <strong>Sentence builder</strong>
          <span>
            {!words.length
              ? 'Add 5 starters and build'
              : sentences
                ? 'Rebuild ' + sentences + (sentences === 1 ? ' sentence' : ' sentences')
                : 'Add a sentence to play'}
          </span>
        </span>
        <ArrowRight />
      </button>
    </section>
  );
}
