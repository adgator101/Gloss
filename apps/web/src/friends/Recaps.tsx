import { ArrowRight, ArrowUpRight, CalendarDays, CalendarRange, Sun, Trophy } from 'lucide-react';
import type { Period, Poster } from '@gloss/core/social';
import { Link } from '../Link.tsx';
import { Artwork } from './Artwork.tsx';
import { describeCard, hasHighlights, periodNames } from './recap.ts';

const symbols = { today: Sun, week: CalendarRange, month: CalendarDays, trophies: Trophy };

function Starter() {
  return (
    <div className="recap-starter">
      <svg
        viewBox="0 0 280 142"
        fill="none"
        aria-hidden
        stroke="#1b1d3f"
        strokeWidth="2.5"
        strokeLinejoin="round"
      >
        <path d="m33 38 81-20 26 98-83 19z" fill="#ffe3a1" />
        <path d="m167 24 78 16-21 95-80-19z" fill="#ff9173" />
        <path d="M80 51h118v82H80z" fill="#fff" />
        <path d="M60 51 138 9l78 42v83H60z" fill="#3464ed" />
        <rect x="79" y="19" width="118" height="106" rx="9" fill="#fff9ec" />
        <path d="m138 31 8 16 18 3-13 12 3 19-16-9-16 9 3-19-13-12 18-3z" fill="#ffc840" />
        <path d="m60 51 78 47 78-47v83H60z" fill="#6588fa" />
        <path d="m60 134 78-51 78 51z" fill="#4268e1" />
        <path
          d="m38 9 3 8 8 3-8 3-3 8-3-8-7-3 7-3zM250 53l4 11 10 4-10 4-4 11-4-11-11-4 11-4z"
          fill="#ffd661"
        />
      </svg>
      <h3>Start your first recap</h3>
      <p>Review a word to fill in your cards. You can preview each design below.</p>
      <Link className="link-btn" to="today">
        Practice now <ArrowRight />
      </Link>
    </div>
  );
}

export function Recaps({ cards, open }: { cards: Poster[]; open: (period: Period) => void }) {
  const active = cards.some(hasHighlights);
  return (
    <section className="card recap-gallery" aria-label="Your recaps">
      <h2>Your recaps</h2>
      {active ? <p>Choose a card to save or send.</p> : <Starter />}
      <div className="recap-options">
        {cards.map((card) => {
          const Icon = symbols[card.period];
          return (
            <button
              key={card.period}
              aria-label={'Open ' + periodNames[card.period] + ' recap'}
              aria-description={describeCard(card)}
              onClick={() => open(card.period)}
            >
              {active ? <Artwork card={card} mini /> : <Icon aria-hidden />}
              <span>
                {periodNames[card.period]}
                <ArrowUpRight size={17} aria-hidden />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
