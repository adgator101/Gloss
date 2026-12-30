import { useEffect, useState } from 'react';
import { ArrowRight, Check, Link2, Send, Share2 } from 'lucide-react';
import type { InvitePreview } from '@gloss/core/social';
import { userMessage } from '@gloss/core/errors';
import { Avatar } from './Avatar.tsx';
import { invitation, inviteLink } from './invite.ts';
import { previewInvite, type CircleState } from './useCircle.ts';

type Props = {
  circle: CircleState;
  name: string;
  owner: string;
  close: () => void;
};

export function InviteDialog({
  circle,
  name,
  owner,
  close,
  initial,
}: Props & { initial?: string }) {
  const [key, setKey] = useState(initial ?? '');
  const [value, setValue] = useState('');
  const [copied, setCopied] = useState(false);
  const [hint, setHint] = useState('');
  const [invalid, setInvalid] = useState('');
  const { data, busy, perform, setError } = circle;
  const profile = data?.profile;
  if (!profile) return circle.error ? null : <p role="status">Checking invitation settings…</p>;
  if (key) return <Invitation {...{ owner, name, circle, close }} token={key} />;

  async function share(copy: boolean) {
    setHint('');
    setCopied(false);
    const token = profile?.token ?? (await perform({ action: 'link', name }))?.token;
    if (!token) return;
    const url = inviteLink(token);
    try {
      if (copy) {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      } else {
        await navigator.share({
          title: 'Join me on Gloss',
          text: 'Let’s practice words together on Gloss.',
          url,
        });
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setHint('Select the invitation link below and copy it to share.');
    }
  }
  const mail = profile.emailAvailable;
  return (
    <div className="circle-form">
      <div className="identity-preview">
        <Avatar name={name} />
        <div>
          <strong>{name}</strong>
          <small>This is how you’ll appear. Your email stays private.</small>
        </div>
      </div>
      {profile.accepts ? (
        <section className="invite-options">
          <h3>Invite by link</h3>
          <p>Your friend opens the link and sends you a request. You decide whether to accept.</p>
          <div className="friend-actions">
            <button
              className="btn primary"
              disabled={busy}
              data-initial
              onClick={() => void share(true)}
            >
              {copied ? <Check /> : <Link2 />}
              {copied ? 'Link copied' : 'Copy invite link'}
            </button>
            {typeof navigator.share === 'function' && (
              <button className="btn" disabled={busy} onClick={() => void share(false)}>
                <Share2 /> Share link
              </button>
            )}
          </div>
          {copied && <small role="status">Paste the link into a message to your friend.</small>}
          {hint && profile.token && (
            <>
              <label>
                {hint}
                <input
                  aria-label="Invitation link"
                  readOnly
                  value={inviteLink(profile.token)}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
            </>
          )}
        </section>
      ) : (
        <section>
          <p>Requests are paused. Allow new requests to share your link.</p>
          <button
            className="link-btn"
            disabled={busy}
            onClick={() => void perform({ action: 'requests', enabled: true })}
          >
            Allow new requests
          </button>
        </section>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const raw = value.trim();
          const token = invitation(raw);
          setError('');
          setInvalid('');
          if (token) return setKey(token);
          if (!mail || !/^[^@\s/:]+@[^@\s/]+\.[^@\s/]+$/.test(raw)) {
            return setInvalid(
              mail
                ? 'Enter a complete email address or a Gloss invitation link.'
                : 'Paste a full Gloss invitation link.',
            );
          }
          if (await perform({ action: 'email', name, email: raw })) close();
        }}
      >
        <label>
          {mail ? 'Email address or invite link' : 'Already have a link?'}
          <input
            autoComplete="off"
            spellCheck={false}
            value={value}
            maxLength={512}
            placeholder={mail ? 'friend@example.com or a Gloss link' : 'Paste a Gloss invite link'}
            onChange={(event) => {
              setValue(event.target.value);
              setInvalid('');
              setError('');
            }}
          />
        </label>
        {mail && (
          <small>
            Requests arrive in Gloss. Your friend must turn on Find me by email in Privacy &amp;
            nudges.
          </small>
        )}
        {invalid && <p role="alert">{invalid}</p>}
        <button className="btn" disabled={busy || !value.trim()}>
          {mail && !invitation(value.trim()) ? (
            <>
              <Send /> Send request
            </>
          ) : (
            <>
              <ArrowRight /> Open invitation
            </>
          )}
        </button>
      </form>
    </div>
  );
}

function Invitation({ owner, token, name, circle, close }: Props & { token: string }) {
  const [invite, setInvite] = useState<InvitePreview>();
  const [error, setError] = useState('');
  const [revision, retry] = useState(0);
  useEffect(() => {
    let live = true;
    void previewInvite(owner, token)
      .then((result) => {
        if (live) setInvite(result);
      })
      .catch((cause) => {
        if (live) setError(userMessage(cause, 'Could not open this invitation.'));
      });
    return () => {
      live = false;
    };
  }, [owner, token, revision]);
  if (error)
    return (
      <div className="circle-form">
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={() => {
            setError('');
            retry((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  if (!invite) return <p role="status">Checking invitation…</p>;
  const { status } = invite;
  const incoming = status === 'incoming';
  return (
    <div className="circle-form invitation-review">
      <Avatar name={invite.name} />
      <h3>{invite.name}</h3>
      <p>
        {
          {
            available:
              'Send a request to practice together. You can share recaps once they accept.',
            self: 'This is your invitation. Send it to a friend to get started.',
            incoming: 'You already have a request from this person. Accept it to become friends.',
            outgoing: 'Your request is pending. You can cancel it in Sent requests.',
            friends: 'You’re already friends. Send them a recap or a practice nudge.',
          }[status]
        }
      </p>
      {incoming || status === 'available' ? (
        <>
          <small>
            You’ll appear as <strong>{name}</strong>. Your email stays private.
          </small>
          <button
            data-initial
            className="btn primary"
            disabled={circle.busy}
            onClick={async () => {
              const done =
                incoming && invite.connection
                  ? await circle.perform({ action: 'accept', id: invite.connection })
                  : await circle.perform({ action: 'invite', name, key: token });
              if (done) close();
            }}
          >
            {incoming ? (
              <>
                <Check /> Accept request
              </>
            ) : (
              <>
                <Send /> Send friend request
              </>
            )}
          </button>
        </>
      ) : (
        <button className="btn" onClick={close}>
          Back to Friends
        </button>
      )}
    </div>
  );
}
