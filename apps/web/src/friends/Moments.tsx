import { BellRing, Images, SendHorizontal } from 'lucide-react';
import type { Friend, Moment } from '@gloss/core/social';
import { Link } from '../Link.tsx';
import { Artwork } from './Artwork.tsx';
import { dateRange, describeCard } from './recap.ts';
import type { CircleState } from './useCircle.ts';

const recapLabels = {
  today: 'a daily recap',
  week: 'a weekly recap',
  month: 'a monthly recap',
  trophies: 'a trophy collection',
};

function When({ sent, now }: { sent: string; now: number }) {
  const date = new Date(sent);
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60000));
  const label =
    minutes < 1
      ? 'Just now'
      : minutes < 60
        ? minutes + ' min ago'
        : minutes < 1440
          ? Math.floor(minutes / 60) + ' hr ago'
          : date.toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: date.getFullYear() !== new Date(now).getFullYear() ? 'numeric' : undefined,
            });
  return (
    <time dateTime={sent} title={date.toLocaleString()}>
      {label}
    </time>
  );
}

export function Moments({
  circle,
  friends,
  now,
  view,
  share,
}: {
  circle: CircleState;
  friends: Friend[];
  now: number;
  view: (id: string) => void;
  share: () => void;
}) {
  const { data, busy, more } = circle;
  if (!data || !friends.length) return null;
  const people = new Map(friends.map((f) => [f.id, f.name]));
  return (
    <section className="card friend-mail" aria-label="Shared moments">
      <h2>Shared moments</h2>
      {!data.cards.items.length ? (
        <div className="first-moment">
          <Images aria-hidden />
          <div>
            <strong>Share your first recap</strong>
            <p>Send a card to a friend. Only the two of you will see it here.</p>
          </div>
          <button className="link-btn" onClick={share}>
            Choose a card
          </button>
        </div>
      ) : (
        <ul>
          {data.cards.items.map((entry) => {
            const name = people.get(entry.friendship);
            if (!name) return null;
            if (entry.card.period === 'nudge')
              return (
                <li key={entry.id}>
                  <span className="friend-bell">
                    <BellRing aria-hidden />
                  </span>
                  <div>
                    <strong>{entry.mine ? 'You nudged ' + name : name + ' nudged you'}</strong>
                    <When sent={entry.sent} now={now} />
                  </div>
                  {!entry.mine && (
                    <Link className="link-btn" to="today">
                      Practice now
                    </Link>
                  )}
                </li>
              );
            const label = recapLabels[entry.card.period];
            return (
              <li key={entry.id}>
                <button className="moment-card" onClick={() => view(entry.id)}>
                  <Artwork card={entry.card} mini />
                  <span>
                    <strong>
                      {entry.mine
                        ? 'You sent ' + label + ' to ' + name
                        : name + ' sent you ' + label}
                    </strong>
                    <small>{describeCard(entry.card)}</small>
                    <When sent={entry.sent} now={now} />
                  </span>
                  <span className="link-btn">View card</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {data.cards.next && (
        <button className="link-btn" disabled={busy} onClick={() => void more('cards')}>
          Show older moments
        </button>
      )}
    </section>
  );
}

export function SharedCard({
  entry,
  person,
  circle,
  close,
  reply,
}: {
  entry?: Moment;
  person?: Friend;
  circle: CircleState;
  close: () => void;
  reply: (to: string) => void;
}) {
  if (!entry || !person || entry.card.period === 'nudge')
    return <p role="status">This card is no longer available.</p>;
  return (
    <div className="shared-card">
      <p>
        {entry.mine ? 'To ' : 'From '}
        <strong>{person.name}</strong> · {dateRange(entry.card)}
      </p>
      <Artwork card={entry.card} />
      {entry.mine ? (
        <button
          className="link-btn"
          disabled={circle.busy}
          onClick={async () => {
            if (await circle.perform({ action: 'withdraw', id: entry.id })) close();
          }}
        >
          Withdraw card
        </button>
      ) : (
        <button className="btn primary" onClick={() => reply(person.id)}>
          <SendHorizontal />
          Send a recap back
        </button>
      )}
    </div>
  );
}
