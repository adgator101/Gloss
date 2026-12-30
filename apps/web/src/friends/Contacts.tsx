import { useState } from 'react';
import { BellRing, Check, UserPlus, Users } from 'lucide-react';
import { handlePattern, type Contact, type SocialAction } from '@gloss/core/social';
import { Pip } from '../../../../packages/mascot/src/Pip.tsx';
import { Modal } from '../Dialogs.tsx';
import { invitation, inviteLink } from './invite.ts';
import type { CircleState } from './useCircle.ts';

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

type Confirm = { action: 'remove' | 'block'; contact: Contact };

export function Contacts({ circle, now }: { circle: CircleState; now: number }) {
  const { data, error, busy, perform, more, setNotice } = circle;
  const [confirm, setConfirm] = useState<Confirm>();
  const [link, setLink] = useState('');
  const [search, setSearch] = useState('');
  const joined = data?.friends.filter((friend) => friend.status === 'friends') ?? [];
  const sent = data?.friends.filter((friend) => friend.status === 'outgoing') ?? [];
  const visible =
    joined.length > 6
      ? joined.filter((friend) =>
          friend.handle.includes(search.trim().toLowerCase().replace(/^@/, '')),
        )
      : joined;
  return (
    <aside className="card friend-list">
      <div className="friend-heading">
        <h2>
          <Users /> Your circle
        </h2>
        <b>{joined.length}</b>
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

          <details className="friend-controls">
            <summary>Privacy &amp; nudges</summary>
            <label className="earlier">
              <input
                type="checkbox"
                checked={data.profile.accepts}
                disabled={busy}
                onChange={(e) => void perform({ action: 'requests', enabled: e.target.checked })}
              />
              Allow new requests
            </label>
            <label className="earlier">
              <input
                type="checkbox"
                checked={data.profile.nudges}
                disabled={busy}
                onChange={(e) => void perform({ action: 'nudges', enabled: e.target.checked })}
              />
              Allow practice nudges
            </label>
            {!!data.blocked.items.length && (
              <>
                <h3>Blocked</h3>
                <ul>
                  {data.blocked.items.map((contact) => (
                    <li key={contact.id}>
                      <strong>@{contact.handle}</strong>
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => void perform({ action: 'unblock', id: contact.id })}
                      >
                        Unblock
                      </button>
                    </li>
                  ))}
                </ul>
                {data.blocked.next && (
                  <button className="link-btn" disabled={busy} onClick={() => void more('blocked')}>
                    Show more blocked people
                  </button>
                )}
              </>
            )}
          </details>
          {!!data.requests.items.length && (
            <section className="friend-requests">
              <h3>Friend requests</h3>
              <ul>
                {data.requests.items.map((contact) => (
                  <li key={contact.id}>
                    <strong>@{contact.handle}</strong>
                    <div className="friend-actions">
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => void perform({ action: 'accept', id: contact.id })}
                      >
                        <Check /> Accept
                      </button>
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => void perform({ action: 'remove', id: contact.id })}
                      >
                        Decline
                      </button>
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => setConfirm({ action: 'block', contact })}
                      >
                        Block
                      </button>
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
          <HandleForm joined {...{ busy, perform }} />
          <small>
            Only the stats you send are visible to Gloss and that friend. You can nudge a friend
            once every 24 hours.
          </small>
          {!!sent.length && (
            <section>
              <h3>Sent requests</h3>
              <ul>
                {sent.map((friend) => (
                  <li key={friend.id}>
                    <strong>@{friend.handle}</strong>
                    <div className="friend-actions">
                      <small>Pending</small>
                      <button
                        className="link-btn"
                        disabled={busy}
                        onClick={() => void perform({ action: 'remove', id: friend.id })}
                      >
                        Cancel
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!!joined.length && (
            <section>
              <h3>Friends</h3>
              {joined.length > 6 && (
                <input
                  className="friend-filter"
                  type="search"
                  aria-label="Filter friends"
                  placeholder="Filter friends"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              )}
              {!visible.length && <p>No matching friends.</p>}
              <ul>
                {visible.map((friend) => {
                  const waiting =
                    !!friend.lastNudge && now - Date.parse(friend.lastNudge) < 86400000;
                  return (
                    <li key={friend.id}>
                      <strong>@{friend.handle}</strong>
                      <div className="friend-actions">
                        <button
                          className="link-btn"
                          disabled={busy || waiting || !friend.nudges}
                          onClick={() => void perform({ action: 'nudge', id: friend.id })}
                        >
                          <BellRing />
                          {!friend.nudges ? 'Nudges off' : waiting ? 'Nudged' : 'Nudge'}
                        </button>
                        <button
                          className="link-btn"
                          disabled={busy}
                          onClick={() => setConfirm({ action: 'remove', contact: friend })}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
      {confirm && (
        <Modal
          title={
            (confirm.action === 'block' ? 'Block @' : 'Remove @') + confirm.contact.handle + '?'
          }
          onClose={() => setConfirm(undefined)}
        >
          {confirm.action === 'remove' ? (
            <>
              <p>Both of you will lose access to your shared cards and nudges.</p>
              <button
                className="btn primary"
                onClick={() => {
                  void perform({ action: 'remove', id: confirm.contact.id });
                  setConfirm(undefined);
                }}
              >
                Remove friend
              </button>
              <button
                className="link-btn"
                onClick={() => setConfirm({ ...confirm, action: 'block' })}
              >
                Block instead
              </button>
            </>
          ) : (
            <>
              <p>
                This removes the connection and shared cards. Neither of you can send a request
                until you unblock them in Privacy &amp; nudges.
              </p>
              <button
                className="btn primary"
                onClick={() => {
                  void perform({ action: 'block', id: confirm.contact.id });
                  setConfirm(undefined);
                }}
              >
                Confirm block
              </button>
            </>
          )}
        </Modal>
      )}
    </aside>
  );
}
