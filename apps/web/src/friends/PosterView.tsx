import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { Circle, Period, Poster, SocialAction } from '@gloss/core/social';
import { periods } from '@gloss/core/social';
import type { LearningStats, PracticeSession } from '@gloss/core';
import { makeRecap, periodNames, initialCard } from './recap.ts';
import { paint, fileName } from './poster.ts';
import { CardExport } from './CardExport.tsx';
import type { RefObject } from 'react';

export function Artwork({
  card,
  mini = false,
  canvasRef,
}: {
  card: Poster;
  mini?: boolean;
  canvasRef?: RefObject<HTMLCanvasElement | null>;
}) {
  const own = useRef<HTMLCanvasElement>(null);
  const ref = canvasRef ?? own;
  useLayoutEffect(() => {
    const canvas = ref.current!;
    let active = true;
    paint(canvas, card);
    if (!document.fonts.check('900 32px Figtree'))
      void document.fonts
        .load('900 32px Figtree')
        .then(() => {
          if (active) paint(canvas, card);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [card, ref]);
  return <canvas ref={ref} role="img" width={mini ? 152 : 1080} height={mini ? 190 : 1350} />;
}

type Props = {
  stats: LearningStats;
  log: PracticeSession[];
  now: number;
  friends: Circle['friends'];
  busy: boolean;
  perform: (action: SocialAction) => Promise<boolean>;
};
export function PosterView({ stats, log, now, friends, busy, perform }: Props) {
  const [period, setPeriod] = useState<Period>(() => initialCard(location.hash).period);
  const [previous, setPrevious] = useState<boolean>(() => initialCard(location.hash).previous);
  const [friend, setFriend] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useMemo(
    () => makeRecap(stats, log, now, period, previous),
    [stats, log, now, period, previous],
  );
  const recipient = friends.find((f) => f.id === friend);
  return (
    <section className="card recap-studio" aria-label="Share a recap">
      <div className="recap-art">
        <Artwork canvasRef={canvas} card={card} />
      </div>
      <div className="recap-tools">
        <h2>Your share card</h2>
        <div className="recap-picker" role="group" aria-label="Card type">
          {periods.map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => {
                setPeriod(p);
                setPrevious(false);
              }}
            >
              {periodNames[p]}
            </button>
          ))}
        </div>
        {period !== 'trophies' && (
          <label className="earlier">
            <input
              type="checkbox"
              checked={previous}
              onChange={(e) => setPrevious(e.target.checked)}
            />
            {period === 'today' ? 'Show yesterday' : 'Show last ' + period}
          </label>
        )}
        <p>
          {period === 'trophies'
            ? 'Every medal tier you’ve earned counts. Your collection stays with you even if a streak ends.'
            : 'Each word recalled correctly counts once across your last 250 saved sessions. Flashcard ratings add reviews and XP.'}
          {card.period !== 'trophies' &&
            card.partialRecall &&
            ' The + marks a minimum because some review details are no longer in your history.'}
        </p>
        <CardExport key={JSON.stringify(card)} canvas={canvas} filename={fileName(card)} />
        {friends.length > 0 && (
          <div className="send-card">
            <label>
              Share privately with
              <select value={recipient?.id ?? ''} onChange={(e) => setFriend(e.target.value)}>
                <option value="">Choose a friend</option>
                {friends.map((f) => (
                  <option key={f.id} value={f.id}>
                    @{f.handle}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn primary"
              disabled={!recipient || busy}
              onClick={() => recipient && void perform({ action: 'share', card, id: recipient.id })}
            >
              <Send />
              Send card
            </button>
          </div>
        )}
        <small>
          {friends.length ? 'Sending replaces your last card of this type for that friend. ' : ''}
          Only the figures shown leave your device when you share. No words or sentences.
        </small>
      </div>
    </section>
  );
}
