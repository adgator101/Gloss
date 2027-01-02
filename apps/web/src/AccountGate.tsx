import { useState, type ReactNode } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { userMessage } from '@gloss/core/errors';
import { firefox, studioOrigin } from '../../../packages/account/src/account.ts';
import { invitation } from './friends/invite.ts';
import { ApprovalProvider } from './AccountSecurity.tsx';
import { AccountProfile } from './accountProfile.ts';
import { useAccountAccess } from './useAccountAccess.ts';
import { embedded } from './library.ts';
import { signOut, useWebSession } from './webSession.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import './account.css';
declare const __GLOSS_DEV_LOGIN__: boolean;

export function AccountGate({ children }: { children: ReactNode }) {
  const closing = useWebSession();
  if (!closing)
    return (
      <ApprovalProvider>
        <AccountAccess>{children}</AccountAccess>
      </ApprovalProvider>
    );
  return (
    <main className="account-gate">
      <div className="gate-banner">
        <Pip mood={closing === 'retry' ? 'retry' : 'ready'} />
      </div>
      <div className="gate-content">
        <h1>Wordbook locked</h1>
        {closing === 'closing' ? (
          <p role="status">Signing out…</p>
        ) : (
          <>
            <p role="alert">
              Gloss couldn’t confirm sign-out. Your browser may still be signed in. Reconnect and
              try again.
            </p>
            <button className="btn primary" onClick={() => void signOut()}>
              Retry sign-out
            </button>
          </>
        )}
      </div>
    </main>
  );
}

function AccountAccess({ children }: { children: ReactNode }) {
  const [manual, setManual] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const { access, profile, busy, error, setError, submit, localCode } = useAccountAccess();
  const { stage } = access;
  const development = stage === 'signin' && access.development;
  if (stage === 'ready')
    return <AccountProfile.Provider value={profile}>{children}</AccountProfile.Provider>;
  const signInLabel = development ? 'Continue with local account' : 'Sign in with Google';
  const [title, action] = {
    loading: ['Opening Gloss…', ''],
    signin: embedded
      ? ['Link this extension', 'Link extension']
      : ['Sign in to Gloss', signInLabel],
    offline: ['Unable to open Gloss', 'Retry'],
    migrate: ['Update your wordbook', 'Update and continue'],
  }[stage];
  return (
    <main className="account-gate">
      <div className="gate-banner">
        <div className="brand">
          <img width="34" height="34" alt="" src="./favicon.svg" />
          Gloss
        </div>
        <Pip mood={error ? 'retry' : 'ready'} />
      </div>
      <div className="gate-content">
        <h1>{title}</h1>
        {invitation() && (
          <p>
            Someone invited you to be friends on Gloss. You’ll see their name after you sign in. You
            decide whether to send a request.
          </p>
        )}
        {profile && (
          <p className="signed-in">
            <CheckCircle2 size={16} />
            <span>
              Signed in as <strong>{profile.email}</strong>
            </span>
          </p>
        )}
        <form
          className="editor"
          key={stage}
          onSubmit={(e) => {
            e.preventDefault();
            void submit(
              new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter),
              recovery,
            );
          }}
        >
          {stage === 'signin' &&
            (embedded ? (
              <>
                <p>
                  Sign in on the website and select <strong>Connect extension</strong>. Return here
                  to start saving words.
                </p>
                <a
                  className="link-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={studioOrigin + '/link'}
                >
                  Connect with Gloss
                </a>
                {!firefox && (
                  <button type="button" className="link-btn" onClick={() => setManual(!manual)}>
                    Use a code instead
                  </button>
                )}
                {manual && (
                  <label>
                    Linking code
                    <input
                      required
                      autoComplete="off"
                      name="secret"
                      type={reveal ? 'text' : 'password'}
                    />
                  </label>
                )}
              </>
            ) : __GLOSS_DEV_LOGIN__ && development ? (
              <>
                <p>
                  {localCode ? (
                    'Confirm sign-in to your ' +
                    (localCode.startsWith('friend.') ? 'second' : 'primary') +
                    ' local account.'
                  ) : (
                    <>
                      Run <code>npm run dev:login</code> in the project terminal. Open the private
                      link or paste it here within five minutes.
                    </>
                  )}
                </p>
                <label>
                  One-time sign-in link
                  <input
                    type="password"
                    name="secret"
                    autoComplete="off"
                    required
                    defaultValue={localCode}
                  />
                </label>
              </>
            ) : (
              <p>
                Sync your words and progress across devices. Gloss manages encryption and can access
                your synced data.
              </p>
            ))}
          {stage === 'migrate' &&
            (embedded ? (
              <>
                <p>
                  Update your existing wordbook once on the website, then reconnect this extension.
                </p>
                <a
                  className="btn primary"
                  href={studioOrigin + '/link'}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Gloss
                </a>
              </>
            ) : (
              <>
                <p>
                  Enter your old {recovery ? 'recovery key' : 'passphrase'} once. After this update,
                  signing in opens your words and progress on every device.
                </p>
                <p>
                  Gloss will manage encryption and can access synced data. Your old secret stays on
                  this device. Other sessions will sign out.
                </p>
                <label>
                  {recovery ? 'Recovery key' : 'Passphrase'}
                  <input
                    key={String(recovery)}
                    autoCapitalize="none"
                    spellCheck={false}
                    type={reveal ? 'text' : 'password'}
                    name="secret"
                    autoComplete={recovery ? 'off' : 'current-password'}
                    required
                  />
                </label>
              </>
            ))}
          {stage === 'migrate' && !embedded && (
            <button
              type="button"
              className="link-btn reveal"
              aria-pressed={reveal}
              onClick={() => setReveal(!reveal)}
            >
              {reveal ? <EyeOff /> : <Eye />} {reveal ? 'Hide' : 'Show'}{' '}
              {recovery ? 'recovery key' : 'passphrase'}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          {stage !== 'loading' &&
            !(embedded && (stage === 'migrate' || (stage === 'signin' && !manual))) && (
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? 'Please wait…' : action}
              </button>
            )}
          {stage === 'migrate' && !embedded && (
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setRecovery(!recovery);
                setReveal(false);
                setError('');
              }}
            >
              Use {recovery ? 'passphrase' : 'recovery key'}
            </button>
          )}
          {profile && (
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() =>
                void signOut().catch((err) => setError(userMessage(err, 'Unable to reach Gloss.')))
              }
            >
              Sign out
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
