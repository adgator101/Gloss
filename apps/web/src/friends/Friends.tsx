import { useState } from 'react';
import { BellRing, RefreshCw } from 'lucide-react';
import type { LearningStats, PracticeSession, learningProgress } from '@gloss/core';
import { Modal } from '../Dialogs.tsx';
import { MedalShelf } from '../Medals.tsx';
import { Artwork, PosterView } from './PosterView.tsx';
import { Contacts } from './Contacts.tsx';
import { useCircle } from './useCircle.ts';
import { describeCard, periodNames } from './recap.ts';
import { invitation } from './invite.ts';
import './friends.css';

export function Friends({
  owner,
  stats,
  log,
  now,
  progress,
}: {
  owner: string;
  stats: LearningStats;
  log: PracticeSession[];
  now: number;
  progress: ReturnType<typeof learningProgress>;
}) {
  const circle = useCircle(owner);
  const { data, busy, perform, more, notice, error, setError } = circle;
  const [view, setView] = useState<string>();
  const friends = data?.friends.filter((f) => f.status === 'friends') ?? [];
  const selected = data?.cards.items.find((c) => c.id === view);
  return (
    <div className="friends-layout" data-invited={!!invitation() || !!data?.requests.items.length}>
      <div className="friends-main">
        <PosterView {...{ stats, log, now, friends, busy, perform }} />
        <section className="card friend-mail" aria-label="Shared moments">
          <div className="friend-heading">
            <h2>Shared moments</h2>
            <button className="link-btn" onClick={() => void perform()} disabled={busy}>
              <RefreshCw />
              Refresh
            </button>
          </div>
          {!data?.cards.items.length ? (
            <p>Cards and nudges you exchange with friends will appear here.</p>
          ) : (
            <ul>
              {data.cards.items.map((entry) => {
                const person = friends.find((f) => f.id === entry.friendship);
                if (!person) return null;
                const nudge = entry.card.period === 'nudge';
                return (
                  <li key={entry.id}>
                    {entry.card.period === 'nudge' ? (
                      <span className="bell">
                        <BellRing />
                      </span>
                    ) : (
                      <button
                        className="mini-card"
                        aria-label={
                          'View ' +
                          periodNames[entry.card.period] +
                          ' card from ' +
                          (entry.mine ? 'you' : person.handle)
                        }
                        onClick={() => setView(entry.id)}
                      >
                        <Artwork card={entry.card} mini />
                      </button>
                    )}
                    <div>
                      <strong>
                        {entry.mine ? 'You → @' + person.handle : '@' + person.handle + ' → You'}
                      </strong>
                      <p>
                        {entry.card.period === 'nudge'
                          ? 'Time for a little practice?'
                          : describeCard(entry.card)}
                      </p>
                      <small>{new Date(entry.sent).toLocaleString()}</small>
                    </div>
                    {entry.mine && !nudge && (
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => void perform({ action: 'withdraw', id: entry.id })}
                      >
                        Withdraw
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {data?.cards.next && (
            <button className="link-btn" disabled={busy} onClick={() => void more('cards')}>
              Show more
            </button>
          )}
        </section>
        <MedalShelf progress={progress} />
      </div>
      <Contacts circle={circle} now={now} />
      {notice && !error && (
        <p className="toast" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="toast friend-notice" role="alert">
          {error}{' '}
          <button disabled={busy} onClick={() => void perform()}>
            Refresh friends
          </button>{' '}
          <button onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {selected && selected.card.period !== 'nudge' && (
        <Modal title="Shared card" className="card-viewer" onClose={() => setView(undefined)}>
          <Artwork card={selected.card} />
        </Modal>
      )}
    </div>
  );
}
