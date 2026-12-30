import { userMessage } from '@gloss/core/errors';
import { useEffect, useState, type ReactNode } from 'react';
import {
  type Profile,
  ACCOUNT_CHANGE,
  inspectAccount,
  linkExtension,
  localBuild,
  logoutAccount,
  SignedOut,
  extensionSignOutWarning,
  studioOrigin,
  unlockAccount,
} from '../../../packages/account/src/account.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';

type Stage = 'loading' | 'signin' | 'create' | 'unlock' | 'ready' | 'offline';
const message = (cause: unknown) => userMessage(cause, 'Unable to reach Gloss.');

async function inspect() {
  try {
    return await inspectAccount();
  } catch (cause) {
    // On this computer there is nobody else to link to.
    if (!localBuild || !(cause instanceof SignedOut)) throw cause;
    await linkExtension();
    return inspectAccount();
  }
}

// Linking and unlocking happen right here, without a detour through a tab.
export function Door({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>('loading');
  const [owner, setOwner] = useState<Profile>();
  const [manual, setManual] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let settled = false;
    const reset = () => location.reload();
    // Another Gloss page may sign out or link a different account.
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (settled && area === 'session' && changes.glossAccount) reset();
    };
    chrome.storage.onChanged.addListener(changed);
    window.addEventListener(ACCOUNT_CHANGE, reset);
    inspect()
      .then(
        (state) => {
          if (!live) return;
          setOwner(state.profile);
          setStage(state.stage);
        },
        (cause) => {
          if (!live) return;
          const signedOut = cause instanceof SignedOut;
          setStage(signedOut ? 'signin' : 'offline');
          if (!signedOut) setError(message(cause));
          else
            void extensionSignOutWarning().then((warning) => {
              if (live && warning) setError(warning);
            });
        },
      )
      .finally(() => (settled = true));
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(changed);
      window.removeEventListener(ACCOUNT_CHANGE, reset);
    };
  }, []);
  if (stage === 'ready') return children;

  async function submit(data: FormData) {
    const value = String(data.get('secret') ?? '');
    setBusy(true);
    setError('');
    try {
      if (stage === 'signin') {
        await linkExtension(value);
        const state = await inspectAccount();
        setOwner(state.profile);
        setStage(state.stage);
      } else if (owner) {
        await unlockAccount(
          owner.id,
          recovery ? { recoveryKey: value.trim() } : { passphrase: value },
        );
        setStage('ready');
      }
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }
  const web = (label: string) => (
    <a className="primary" href={studioOrigin + '/link'} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  return (
    <div className="popup door" data-theme="light">
      <Pip mood={error ? 'retry' : 'ready'} />
      <h1>
        {
          {
            loading: 'Opening Gloss',
            signin: 'Connect your wordbook',
            create: 'Finish setting up',
            unlock: 'Welcome back',
            offline: 'Can’t reach Gloss',
          }[stage]
        }
      </h1>
      {owner && <p>{owner.email}</p>}
      {stage === 'create' && (
        <>
          <p>Choose a passphrase on the website first. It keeps your words private.</p>
          {web('Open Gloss')}
        </>
      )}
      {stage === 'signin' && (
        <>
          <p>Sign in on the website and approve this browser. Then unlock your wordbook here.</p>
          {web('Connect with Gloss')}
          <button className="link-btn" onClick={() => setManual(!manual)}>
            Use a code instead
          </button>
        </>
      )}
      {stage === 'offline' && (
        <button className="primary" onClick={() => location.reload()}>
          Try again
        </button>
      )}
      {((stage === 'signin' && manual) || stage === 'unlock') && (
        <form
          key={stage + recovery}
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <label>
            {stage === 'signin' ? 'Linking code' : recovery ? 'Recovery key' : 'Passphrase'}
            <input
              autoFocus
              required
              name="secret"
              type="password"
              autoComplete={stage === 'unlock' && !recovery ? 'current-password' : 'off'}
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'One moment…' : stage === 'signin' ? 'Connect' : 'Unlock'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {stage === 'unlock' && (
        <div className="door-links">
          <button onClick={() => setRecovery(!recovery)}>
            Use {recovery ? 'passphrase' : 'recovery key'}
          </button>
          {!localBuild && (
            <button onClick={() => void logoutAccount().catch((e) => setError(message(e)))}>
              Disconnect
            </button>
          )}
        </div>
      )}
    </div>
  );
}
