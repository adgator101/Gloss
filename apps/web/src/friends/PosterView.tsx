import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, Send, Share2 } from 'lucide-react';
import type { Circle, Period, Poster, SocialAction } from '@gloss/core/social';
import { periods } from '@gloss/core/social';
import type { LearningStats, PracticeSession } from '@gloss/core';
import { makeRecap, periodNames, initialCard } from './recap.ts';
import { paint, toFile } from './poster.ts';

export function Artwork({ card, mini = false }: { card: Poster; mini?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    let active = true;
    paint(canvas, card);
    void document.fonts.ready.then(() => {
      if (active) paint(canvas, card);
    });
    return () => {
      active = false;
    };
  }, [card]);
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
  const [error, setError] = useState('');
  const frame = useRef<HTMLDivElement>(null);
  const card = useMemo(
    () => makeRecap(stats, log, now, period, previous),
    [stats, log, now, period, previous],
  );
  const recipient = friends.find((f) => f.id === friend);
  const native =
    typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [new File([], 'gloss.png', { type: 'image/png' })] });
  async function share(external: boolean) {
    setError('');
    try {
      const file = await toFile(frame.current!.querySelector('canvas')!, card);
      if (external) {
        await navigator.share({ files: [file], title: 'My Gloss recap' });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError'))
        setError('Couldn’t share the picture. Save the PNG and try your social app directly.');
    }
  }
  return (
    <section className="card recap-studio" aria-label="Share a recap">
      <div ref={frame} className="recap-art">
        <Artwork card={card} />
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
        <div className="export-actions">
          <button className="btn" onClick={() => void share(false)}>
            <Download />
            Save PNG
          </button>
          {native && (
            <button className="btn" onClick={() => void share(true)}>
              <Share2 />
              Share
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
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
