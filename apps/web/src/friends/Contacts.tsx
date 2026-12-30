import { distinguish } from './labels.ts';
import { useState } from 'react';
import {
  BellRing,
  Check,
  Ellipsis,
  Search,
  Send,
  SendHorizontal,
  ShieldBan,
  Sparkle,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import type { Contact, Friend } from '@gloss/core/social';
import { Pip } from '../../../../packages/mascot/src/Pip.tsx';
import { Avatar } from './Avatar.tsx';
import type { CircleState } from './useCircle.ts';

export function Welcome({ invite }: { invite: () => void }) {
  return (
    <section className="card friends-welcome">
      <div className="invite-art" aria-hidden>
        <svg viewBox="0 0 210 112" fill="none" stroke="currentColor" strokeWidth="2">
          <path
            d="M13 105c-9-36 12-67 63-67s36 45 13 32C62 55 108 10 165 19"
            strokeDasharray="4 6"
            strokeLinecap="round"
          />
        </svg>
        <Send className="paper-plane" fill="white" />
        <Sparkle className="star" fill="white" />
        <Pip mood="happy" />
      </div>
      <div>
        <h2>Bring a friend along</h2>
        <p>
          Send each other a practice nudge or celebrate a good week with a recap. You choose what to
          share.
        </p>
        <button className="btn primary" onClick={invite}>
          <UserPlus />
          Add friend
        </button>
      </div>
    </section>
  );
}

function Nudge({ person, now, circle }: { person: Friend; now: number; circle: CircleState }) {
  const until = person.lastNudge ? new Date(person.lastNudge).getTime() + 86400000 : 0;
  const waiting = until > now;
  const hint = !person.nudges
    ? 'This friend has turned off practice nudges.'
    : waiting
      ? 'Nudge again ' +
        new Date(until).toLocaleString(undefined, {
          weekday: 'short',
          hour: 'numeric',
          minute: '2-digit',
        })
      : 'Send a practice reminder in Gloss. Once per friend every 24 hours.';
  const label = !person.nudges ? 'Nudges off' : waiting ? 'Nudged' : 'Nudge';
  return (
    <button
      className="nudge"
      title={hint}
      aria-label={label + ' · ' + person.name}
      aria-description={hint}
      disabled={!person.nudges || waiting || circle.busy}
      onClick={() =>
        void circle.perform(
          { action: 'nudge', id: person.id },
          'Practice nudge sent to ' + person.name + '.',
        )
      }
    >
      {waiting && person.nudges ? <Check /> : <BellRing />}
      {label}
    </button>
  );
}

export type Manage = { contact: Contact; request: boolean };

export function Contacts({
  circle,
  now,
  friends,
  share,
  manage,
}: {
  circle: CircleState;
  now: number;
  friends: Friend[];
  share: (id: string) => void;
  manage: (item: Manage) => void;
}) {
  const { data, busy, perform, more } = circle;
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  if (!data) return null;
  const incoming = distinguish(data.requests.items);
  const sent = distinguish(data.friends.filter((f) => f.status === 'outgoing'));
  const searchable = friends.length > 6;
  const query = searchable ? search.trim().toLocaleLowerCase() : '';
  const visible = query
    ? friends.filter((f) => f.name.toLocaleLowerCase().includes(query))
    : searchable && !expanded
      ? friends.slice(0, 6)
      : friends;
  function options(contact: Contact, request: boolean) {
    const label = (request ? 'Manage request from ' : 'Manage friendship with ') + contact.name;
    return (
      <button
        className="btn icon"
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={() => manage({ contact, request })}
      >
        <Ellipsis />
      </button>
    );
  }
  return (
    <>
      {incoming.length > 0 && (
        <section className="card friend-requests" aria-label="Friend requests">
          <h2>
            Friend requests{' '}
            <b>
              {incoming.length}
              {data.requests.next && '+'}
            </b>
          </h2>
          <ul className="people">
            {incoming.map((person) => (
              <li key={person.id}>
                <div className="person">
                  <Avatar name={person.name} />
                  <strong>{person.name}</strong>
                </div>
                <div className="friend-actions">
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        { action: 'accept', id: person.id },
                        'You and ' + person.name + ' are now friends!',
                      )
                    }
                  >
                    <Check /> Accept
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void perform({ action: 'remove', id: person.id }, 'Request declined.')
                    }
                  >
                    Decline
                  </button>
                  {options(person, true)}
                </div>
              </li>
            ))}
          </ul>
          {data.requests.next && (
            <button className="link-btn" disabled={busy} onClick={() => void more('requests')}>
              Show more requests
            </button>
          )}
        </section>
      )}
      {friends.length > 0 && (
        <section className="card friend-list" aria-label="Your friends">
          <h2>
            Your friends <b>{friends.length}</b>
          </h2>
          {searchable && (
            <label className="friend-filter">
              <Search aria-hidden size={18} />
              <input
                type="search"
                aria-label="Search friends"
                placeholder="Search friends"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
          <ul className="people">
            {visible.map((person) => (
              <li key={person.id}>
                <div className="person">
                  <Avatar name={person.name} />
                  <div>
                    <strong>{person.name}</strong>
                    <small className="friend-since">
                      Friends since{' '}
                      {new Date(person.since).toLocaleDateString(undefined, {
                        month: 'short',
                        year: 'numeric',
                      })}
                    </small>
                  </div>
                </div>
                <div className="friend-actions">
                  <Nudge {...{ person, now, circle }} />
                  <button
                    className="btn icon"
                    title="Send a recap"
                    aria-label={'Send a recap to ' + person.name}
                    disabled={busy}
                    onClick={() => share(person.id)}
                  >
                    <SendHorizontal />
                  </button>
                  {options(person, false)}
                </div>
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p role="status">No friends match your search.</p>}
          {searchable && !query && (
            <button
              className="link-btn"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? 'Show fewer friends' : 'Show all ' + friends.length + ' friends'}
            </button>
          )}
        </section>
      )}
      {sent.length > 0 && (
        <section className="card friend-list" aria-label="Sent requests">
          <h2>
            Sent requests <b>{sent.length}</b>
          </h2>
          <ul className="people">
            {sent.map((person) => (
              <li key={person.id}>
                <div className="person">
                  <Avatar name={person.name} />
                  <div>
                    <strong>{person.name}</strong>
                    <small>Waiting for a reply</small>
                  </div>
                </div>
                <button
                  className="link-btn"
                  disabled={busy}
                  onClick={() =>
                    void perform({ action: 'remove', id: person.id }, 'Request cancelled.')
                  }
                >
                  Cancel request
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function ManageFriend({
  circle,
  contact,
  request,
  close,
}: Manage & { circle: CircleState; close: () => void }) {
  const [action, setAction] = useState<'block' | 'remove'>();
  const blocked = action === 'block';
  return (
    <div className="circle-form">
      <div className="identity-preview">
        <Avatar name={contact.name} />
        <div>
          <strong>{contact.name}</strong>
          <small>Connection reference · {contact.id.slice(0, 6).toUpperCase()}</small>
        </div>
      </div>
      {!action ? (
        <>
          {!request && (
            <button className="btn" onClick={() => setAction('remove')}>
              <UserMinus />
              Remove friend
            </button>
          )}
          <button className="btn danger" onClick={() => setAction('block')}>
            <ShieldBan />
            Block this person
          </button>
        </>
      ) : (
        <>
          <p>
            {request
              ? 'This request will disappear.'
              : 'You’ll no longer be friends. Your shared cards and nudges will disappear for both of you.'}{' '}
            {blocked
              ? 'They can’t invite you again unless you unblock them.'
              : 'Either of you can send a new request.'}
          </p>
          <div className="friend-actions">
            <button
              className="btn danger"
              disabled={circle.busy}
              onClick={async () => {
                if (await circle.perform({ action, id: contact.id })) close();
              }}
            >
              {blocked ? 'Confirm block' : 'Confirm removal'}
            </button>
            <button className="btn" disabled={circle.busy} onClick={close}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
