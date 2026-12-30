import { useMemo, useRef, useState } from 'react';
import { LockKeyhole, Send } from 'lucide-react';
import type { Friend, Period } from '@gloss/core/social';
import { periods } from '@gloss/core/social';
import type { LearningStats, PracticeSession } from '@gloss/core';
import type { CircleState } from './useCircle.ts';
import { makeRecap, dateRange, periodNames } from './recap.ts';
import { fileName } from './poster.ts';
import { CardExport } from './CardExport.tsx';
import { Artwork } from './Artwork.tsx';

export type Activity = {
  stats: LearningStats;
  log: PracticeSession[];
  now: number;
};

export type RecapOptions = {
  period: Period;
  previous?: boolean;
  recipient?: string;
};

type Props = Activity & {
  friends: Friend[];
  circle: CircleState;
  initial: RecapOptions;
  close: () => void;
};

export function PosterView({ stats, log, now, friends, circle, initial, close }: Props) {
  const [period, setPeriod] = useState(initial.period);
  const [previous, setPrevious] = useState(initial.previous ?? false);
  const [friend, setFriend] = useState(initial.recipient ?? '');
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useMemo(
    () => makeRecap(stats, log, now, period, previous),
    [stats, log, now, period, previous],
  );
  const recipient = friends.find((f) => f.id === friend);
  return (
    <div className="recap-studio">
      <div className="recap-art">
        <Artwork canvasRef={canvas} card={card} />
      </div>
      <div className="recap-tools">
        <div className="recap-picker" role="group" aria-label="Card type">
          {periods.map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              disabled={circle.busy}
              onClick={() => {
                if (p !== period) {
                  setPeriod(p);
                  setPrevious(false);
                }
              }}
            >
              {periodNames[p]}
            </button>
          ))}
        </div>
        <div className="card-date">
          <strong aria-live="polite">{dateRange(card)}</strong>
          {period !== 'trophies' && (
            <label className="earlier">
              <input
                type="checkbox"
                checked={previous}
                disabled={circle.busy}
                onChange={(e) => setPrevious(e.target.checked)}
              />
              {period === 'today' ? 'Show yesterday' : 'Show last ' + period}
            </label>
          )}
        </div>
        <CardExport key={JSON.stringify(card)} canvas={canvas} filename={fileName(card)} />
        {friends.length > 0 && (
          <div className="send-card">
            <label htmlFor="recap-recipient">
              <LockKeyhole size={16} aria-hidden />
              Send privately in Gloss
            </label>
            <div>
              <select
                id="recap-recipient"
                disabled={circle.busy}
                value={recipient?.id ?? ''}
                onChange={(e) => setFriend(e.target.value)}
              >
                <option value="">Choose a friend</option>
                {friends.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button
                className="btn primary"
                disabled={!recipient || circle.busy}
                onClick={async () => {
                  if (
                    recipient &&
                    (await circle.perform(
                      { action: 'share', card, id: recipient.id },
                      'Card sent to ' + recipient.name + '!',
                    ))
                  )
                    close();
                }}
              >
                <Send />
                Send card
              </button>
            </div>
            <small>
              Only the figures on this card are shared with Gloss and your friend. Sending replaces
              the last card of this type you sent them.
            </small>
          </div>
        )}
        <details>
          <summary>What’s on this card?</summary>
          <p>
            {period === 'trophies'
              ? 'Every medal tier you’ve earned counts. Your collection stays with you even if a streak ends.'
              : 'Each word recalled correctly counts once across your last 250 saved sessions. Flashcard ratings add reviews and XP.'}
            {card.period !== 'trophies' &&
              card.partialRecall &&
              ' The + marks a minimum because some review details are no longer in your history.'}{' '}
            Your name, words and sentences stay off the image.
          </p>
        </details>
      </div>
    </div>
  );
}
