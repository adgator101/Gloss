import { useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { userMessage } from '@gloss/core/errors';
import { firefox, studioOrigin } from '../../../packages/account/src/account.ts';
import { invitation } from './friends/invite.ts';
import { ApprovalProvider, ExtensionApproval } from './AccountSecurity.tsx';
import { AccountProfile } from './accountProfile.ts';
import { useAccountAccess } from './useAccountAccess.ts';
import { embedded } from './library.ts';
import { route } from './route.ts';
import { signOut, useWebSession } from './webSession.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import './account.css';
declare const __GLOSS_LOCAL_FRIENDS__: boolean;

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
  const { access, profile, busy, error, setError, submit } = useAccountAccess();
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
    create: ['Protect your wordbook', 'Create recovery key'],
    confirm: ['Keep your recovery key', 'Create wordbook'],
    unlock: ['Unlock your wordbook', 'Unlock'],
  }[stage];
  return (
    <main className="account-gate">
      <div className="gate-banner">
        <div className="brand">
          <img width="34" height="34" alt="" src="./favicon.svg" />
          Gloss
        </div>
        <Pip mood={error ? 'retry' : stage === 'confirm' ? 'happy' : 'ready'} />
      </div>
      <div className="gate-content">
        {(stage === 'create' || stage === 'confirm') && (
          <strong className="setup-step">
            Wordbook setup · Step {stage === 'create' ? 1 : 2} of 2
          </strong>
        )}
        <h1>{title}</h1>
        {invitation() && (
          <p>
            Someone invited you to be friends on Gloss. You’ll see their name after you unlock. You
            decide whether to send a request.
          </p>
        )}
        {profile && <p>{profile.email}</p>}
        {profile && stage === 'unlock' && !embedded && route() === 'link' && (
          <div className="account-block">
            <ExtensionApproval owner={profile.id}>
              Approve this browser extension here. Unlock inside the extension to start saving.
            </ExtensionApproval>
          </div>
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
                  to unlock your wordbook.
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
            ) : (
              <p>
                {development
                  ? 'This development account saves your encrypted wordbook in PostgreSQL on this computer.'
                  : 'Practice your saved words on the web and in the extension. Your encrypted wordbook travels with your account.'}
              </p>
            ))}
          {stage === 'create' && (
            <>
              <p>
                Create a passphrase of at least 12 characters. Gloss encrypts your words, notes and
                progress before saving them to your account.
              </p>
              <label>
                Passphrase
                <input
                  name="secret"
                  type={reveal ? 'text' : 'password'}
                  minLength={12}
                  required
                  autoComplete="new-password"
                />
              </label>
              <label>
                Confirm passphrase
                <input
                  name="repeat"
                  type={reveal ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                />
              </label>
            </>
          )}
          {stage === 'confirm' && (
            <>
              <p>
                Save this key somewhere safe. If you lose both the key and your passphrase, Gloss
                cannot recover your wordbook.
              </p>
              <label>
                Recovery key
                <input
                  readOnly
                  value={access.setup.recoveryKey}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <label className="acknowledge">
                <input required type="checkbox" /> I saved my recovery key
              </label>
            </>
          )}
          {stage === 'unlock' && (
            <>
              <label>
                {recovery ? 'Recovery key' : 'Passphrase'}
                <input
                  key={String(recovery)}
                  type={reveal ? 'text' : 'password'}
                  name="secret"
                  autoComplete={recovery ? 'off' : 'current-password'}
                  required
                />
              </label>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setRecovery(!recovery);
                  setReveal(false);
                  setError('');
                }}
              >
                Use {recovery ? 'passphrase' : 'recovery key'}
              </button>
            </>
          )}
          {(stage === 'create' || stage === 'unlock') && (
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
          {stage !== 'loading' && !(embedded && stage === 'signin' && !manual) && (
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? 'Please wait…' : action}
            </button>
          )}
          {__GLOSS_LOCAL_FRIENDS__ &&
            development &&
            stage === 'signin' &&
            !embedded &&
            route() === 'friends' && (
              <button type="submit" name="local" value="friend" className="btn" disabled={busy}>
                Use second local account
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
