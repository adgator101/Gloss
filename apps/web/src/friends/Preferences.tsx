import { distinguish } from './labels.ts';
import { useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { Avatar } from './Avatar.tsx';
import type { CircleState } from './useCircle.ts';

export function Preferences({
  circle,
  name,
  accountName,
}: {
  circle: CircleState;
  name: string;
  accountName: string;
}) {
  const { data, busy, perform, more } = circle;
  const [replace, setReplace] = useState(false);
  if (!data) return <p role="status">Loading preferences…</p>;
  const { profile } = data;
  return (
    <div className="circle-form">
      <div className="identity-preview">
        <Avatar name={name} />
        <div>
          <strong>{name}</strong>
          <small>Your name on requests and invitations. Downloaded cards leave it out.</small>
          {name !== accountName && (
            <button
              className="link-btn"
              disabled={busy}
              onClick={() => void perform({ action: 'name', name: accountName })}
            >
              Use my account name · {accountName}
            </button>
          )}
        </div>
      </div>
      <section className="friend-settings">
        <label>
          <span>
            Allow new requests
            <small>Pause new invitations without removing existing friends.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Allow new requests"
            checked={profile.accepts}
            disabled={busy}
            onChange={(e) => void perform({ action: 'requests', enabled: e.target.checked })}
          />
        </label>
        {profile.emailAvailable && (
          <label>
            <span>
              Find me by email
              <small>
                People who know your exact account email can send a request in Gloss. Your email
                won’t appear on your profile.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Find me by email"
              checked={profile.discoverable}
              disabled={busy || (!profile.accepts && !profile.discoverable)}
              onChange={(e) =>
                void perform({ action: 'discovery', enabled: e.target.checked, name })
              }
            />
          </label>
        )}
        <label>
          <span>
            Allow practice nudges<small>One reminder per friend every 24 hours.</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Allow practice nudges"
            checked={profile.nudges}
            disabled={busy}
            onChange={(e) => void perform({ action: 'nudges', enabled: e.target.checked })}
          />
        </label>
      </section>
      {profile.accepts && profile.canReset && (
        <section>
          {replace ? (
            <>
              <p>
                Replace your invitation link? Old links will stop working. Existing friends won’t
                change.
              </p>
              <div className="friend-actions">
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await perform(
                        { action: 'link', name, replace: true },
                        'Old invite links are no longer valid.',
                      )
                    )
                      setReplace(false);
                  }}
                >
                  Replace link
                </button>
                <button className="btn" disabled={busy} onClick={() => setReplace(false)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <button className="link-btn" disabled={busy} onClick={() => setReplace(true)}>
              <RotateCcw />
              Reset invite link
            </button>
          )}
        </section>
      )}
      {!!data.blocked.items.length && (
        <section>
          <h3>Blocked people</h3>
          <ul className="people">
            {distinguish(data.blocked.items).map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <button
                  className="link-btn"
                  disabled={busy}
                  onClick={() => void perform({ action: 'unblock', id: person.id })}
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
        </section>
      )}
      <small className="friend-safe">
        <ShieldCheck aria-hidden />
        Only summaries you choose to send are visible to Gloss and that friend. Your wordbook stays
        encrypted.
      </small>
    </div>
  );
}
