import { inviteLink, invitation } from './invite.ts';
import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, RefreshCw, UserPlus, Users } from 'lucide-react';
import type { LearningStats, PracticeSession } from '@gloss/core';
import { UserError, userMessage } from '@gloss/core/errors';
import {
  handlePattern,
  type Circle,
  type SocialAction,
  type SocialResult,
} from '@gloss/core/social';
import { accountApi } from '../../../../packages/account/src/account.ts';
import { Pip } from '../../../../packages/mascot/src/Pip.tsx';
import { Modal } from '../Dialogs.tsx';
import { MedalShelf } from '../Medals.tsx';
import type { learningProgress } from '@gloss/core';
import { Artwork, PosterView } from './PosterView.tsx';
import { describeCard, periodNames } from './recap.ts';
import './friends.css';

const errors = {
  taken: 'That handle is taken. Try a different one.',
  unavailable: 'This action is unavailable. Check the handle or refresh your friends.',
  daily: 'You can nudge the same friend once every 24 hours.',
  full: 'Your friend list is full. Remove a request or friend to make room.',
};
const success = {
  join: 'Your handle is ready.',
  requests: 'Request settings saved.',
  invite: 'Friend request sent.',
  accept: 'You’re now friends!',
  remove: 'Connection removed.',
  nudge: 'Nudge sent!',
  share: 'Card sent!',
  withdraw: 'Card removed for both of you.',
};
function HandleForm({
  joined,
  busy,
  perform,
}: {
  joined: boolean;
  busy: boolean;
  perform: (action: SocialAction) => Promise<boolean>;
}) {
  const [handle, setHandle] = useState(() => (joined ? invitation() : ''));
  const valid = handlePattern.test(handle);
  return (
    <form
      className="handle-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid)
          void perform({ action: joined ? 'invite' : 'join', handle }).then((ok) => {
            if (ok) {
              setHandle('');
              if (joined && invitation()) history.replaceState(null, '', location.pathname);
            }
          });
      }}
    >
      <label>
        {joined ? 'Add by exact handle' : 'Choose a friend handle'}
        <span>
          @
          <input
            placeholder={joined ? 'friend_handle' : 'your_handle'}
            autoComplete="off"
            maxLength={24}
            value={handle}
            onChange={(e) => setHandle(e.target.value.trim().toLowerCase().replace(/^@/, ''))}
          />
        </span>
      </label>
      {(!joined || (!!handle && !valid)) && (
        <small>3–24 letters, digits or underscores. Start with a letter.</small>
      )}
      <button className="btn primary" disabled={busy || !valid}>
        <UserPlus />
        {joined ? 'Send request' : 'Create handle'}
      </button>
    </form>
  );
}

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
  const [data, setData] = useState<Circle>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [remove, setRemove] = useState<Circle['friends'][number]>();
  const [view, setView] = useState<string>();
  const [link, setLink] = useState('');
  const [limit, setLimit] = useState(12);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const load = useCallback(async () => {
    const result = await accountApi<{ owner: string; circle: Circle }>('friends');
    if (result.owner !== owner) throw new UserError('Account changed. Refresh Gloss.');
    setData(result.circle);
  }, [owner]);
  useEffect(() => {
    const refresh = () => {
      void load().catch((cause) => setError(userMessage(cause, 'Could not refresh friends.')));
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);
  async function perform(change?: SocialAction) {
    if (busy) return false;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (change) {
        const result = await accountApi<SocialResult>('friends', { owner, change });
        if (!result.ok) throw new UserError(errors[result.reason]);
        setNotice(success[change.action]);
      }
      await load();
      return true;
    } catch (cause) {
      setError(userMessage(cause, 'Could not update friends. Try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const friends = data?.friends.filter((f) => f.status === 'friends') ?? [];
  const selected = data?.cards.find((c) => c.id === view);
  return (
    <div className="friends-layout">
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
          {!data?.cards.length ? (
            <p>Cards and nudges you exchange with friends will appear here.</p>
          ) : (
            <ul>
              {data.cards.slice(0, limit).map((entry) => {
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
          {data && data.cards.length > limit && (
            <button className="link-btn" onClick={() => setLimit((n) => n + 12)}>
              Show more
            </button>
          )}
        </section>
        <MedalShelf progress={progress} />
      </div>
      <aside className="card friend-list">
        <div className="friend-heading">
          <h2>
            <Users /> Your circle
          </h2>
          <b>{friends.length}</b>
        </div>
        {!data && !error && <p>Loading friends…</p>}
        {data && !data.profile && (
          <>
            <div className="circle-welcome">
              <Pip mood="happy" />
              <strong>Learn together</strong>
            </div>
            {invitation() && (
              <strong>@{invitation()} invited you. Choose your handle to send a request.</strong>
            )}
            <p>
              Friends can find you by your exact handle. Pick one you want to keep. Your name, email
              and wordbook stay private.
            </p>
            <HandleForm joined={false} {...{ busy, perform }} />
            <small>
              Joining is optional. You can save and share a picture without a handle. Sent stats are
              visible to Gloss and the chosen friend.
            </small>
          </>
        )}
        {data?.profile && (
          <>
            <strong className="friend-handle">@{data.profile.handle}</strong>
            <button
              className="link-btn"
              onClick={async () => {
                const url = inviteLink(data.profile!.handle);
                try {
                  await navigator.clipboard.writeText(url);
                  setNotice('Invite link copied!');
                } catch {
                  setLink(url);
                }
              }}
            >
              Copy invite link
            </button>
            {link && <small className="invite-copy">{link}</small>}
            <label className="earlier">
              <input
                type="checkbox"
                checked={data.profile.accepts}
                disabled={busy}
                onChange={(e) => void perform({ action: 'requests', enabled: e.target.checked })}
              />
              Allow new requests
            </label>
            <HandleForm joined {...{ busy, perform }} />
            <small>
              Only the stats you send are visible to Gloss and that friend. Nudges are limited to
              one per friend every 24 hours.
            </small>
            <ul>
              {data.friends.map((f) => {
                const waiting = data.cards.some(
                  (c) =>
                    c.mine &&
                    c.friendship === f.id &&
                    c.card.period === 'nudge' &&
                    now - Date.parse(c.sent) < 86400000,
                );
                return (
                  <li key={f.id}>
                    <strong>@{f.handle}</strong>
                    <div className="friend-actions">
                      {f.status === 'incoming' ? (
                        <button
                          className="link-btn"
                          disabled={busy}
                          onClick={() => void perform({ action: 'accept', id: f.id })}
                        >
                          <Check />
                          Accept
                        </button>
                      ) : f.status === 'outgoing' ? (
                        <small>Pending</small>
                      ) : (
                        <button
                          className="link-btn"
                          disabled={busy || waiting}
                          onClick={() => void perform({ action: 'nudge', id: f.id })}
                        >
                          <BellRing />
                          {waiting ? 'Nudged' : 'Nudge'}
                        </button>
                      )}
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() =>
                          f.status === 'friends'
                            ? setRemove(f)
                            : void perform({ action: 'remove', id: f.id })
                        }
                      >
                        {f.status === 'friends'
                          ? 'Remove'
                          : f.status === 'incoming'
                            ? 'Decline'
                            : 'Cancel'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </aside>
      {notice && !error && (
        <p className="toast" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="toast friend-notice" role="alert">
          {error} <button onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {remove && (
        <Modal title={'Remove @' + remove.handle + '?'} onClose={() => setRemove(undefined)}>
          <p>Both of you will lose access to your shared cards and nudges.</p>
          <button
            className="btn primary"
            onClick={() => {
              void perform({ action: 'remove', id: remove.id });
              setRemove(undefined);
            }}
          >
            Remove friend
          </button>
        </Modal>
      )}
      {selected && selected.card.period !== 'nudge' && (
        <Modal title="Shared card" className="card-viewer" onClose={() => setView(undefined)}>
          <Artwork card={selected.card} />
        </Modal>
      )}
    </div>
  );
}
