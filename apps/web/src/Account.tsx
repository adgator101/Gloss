import { ProfileEditor } from './ProfileEditor.tsx';
import type { SocialResult } from '@gloss/core/social';
import { invitation } from './friends/invite.ts';
import { AccountSecurity, ApprovalProvider, ExtensionApproval } from './AccountSecurity.tsx';
import { UserError, userMessage } from '@gloss/core/errors';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  Copy,
  Download,
  Puzzle,
  Eye,
  EyeOff,
  LockKeyhole,
  LogOut,
  Pencil,
  ShieldCheck,
  Target,
  Upload,
} from 'lucide-react';
import {
  type learningProgress,
  decryptPractice,
  mergeHistory,
  mergeImport,
  mergePractice,
  mergeStats,
} from '@gloss/core';
import {
  api,
  accountApi,
  identity,
  inspectAccount,
  prepareAccount,
  unlockAccount,
  extensionSignOutWarning,
  linkExtension,
  autoConnect,
  firefox,
  studioOrigin,
  SignedOut,
  ACCOUNT_CHANGE,
  type Profile,
} from '../../../packages/account/src/account.ts';
import { accessLibrary, legacyLibrary, embedded, type Library } from './library.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import './account.css';
import { go, route } from './route.ts';
import { notifySignIn, signOut, useWebSession } from './webSession.ts';

const User = createContext<Profile | null>(null);
declare const __GLOSS_LOCAL_FRIENDS__: boolean;

type Stage = 'loading' | 'signin' | 'create' | 'confirm' | 'unlock' | 'ready' | 'offline';
const message = (cause: unknown) => userMessage(cause, 'Unable to reach Gloss.');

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
  const [stage, setStage] = useState<Stage>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof prepareAccount>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reveal, setReveal] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [development, setDevelopment] = useState(false);
  function apply(state: Awaited<ReturnType<typeof inspectAccount>>) {
    if (!embedded && location.hash === '#sync') {
      const page = sessionStorage.getItem('glossReturn');
      const invited = sessionStorage.getItem('glossInvite');
      sessionStorage.removeItem('glossInvite');
      sessionStorage.removeItem('glossReturn');
      go(page === 'link' || page === 'account' || page === 'friends' ? page : 'today', {
        replace: true,
      });
      if (page === 'friends' && invited)
        history.replaceState(null, '', '/friends#invite=' + encodeURIComponent(invited));
      notifySignIn();
    }
    setProfile(state.profile);
    setStage(state.stage);
  }
  useEffect(() => {
    let live = true;
    const reset = () => location.reload();
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (
        area === 'session' &&
        'glossAccount' in changes &&
        (!autoConnect || (changes.glossAccount as chrome.storage.StorageChange).oldValue)
      )
        reset();
    };

    const inspect = () =>
      inspectAccount().catch(async (err) => {
        if (!embedded || !autoConnect || !(err instanceof SignedOut)) throw err;
        await linkExtension();
        return inspectAccount();
      });
    void inspect()
      .then((state) => {
        if (live) apply(state);
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof SignedOut) {
          if (embedded)
            void extensionSignOutWarning().then((warning) => {
              if (live && warning) setError(warning);
            });
          setDevelopment(err.development);
          setStage('signin');
          if (location.hash === '#sync-error')
            setError('Google sign-in did not finish. Please try again.');
        } else {
          setStage('offline');
          setError(message(err));
        }
      });
    window.addEventListener(ACCOUNT_CHANGE, reset);

    if (embedded) chrome.storage.onChanged.addListener(changed);
    return () => {
      live = false;
      window.removeEventListener(ACCOUNT_CHANGE, reset);
      if (embedded) chrome.storage.onChanged.removeListener(changed);
    };
  }, []);
  useEffect(() => {
    if (!profile) return;
    let live = true;
    const verify = () => {
      if (document.visibilityState === 'visible')
        void identity()
          .then((user) => {
            if (live && user.id !== profile.id) location.reload();
          })
          .catch((err) => {
            if (live && err instanceof SignedOut) location.reload();
          });
    };
    window.addEventListener('focus', verify);
    return () => {
      live = false;
      window.removeEventListener('focus', verify);
    };
  }, [profile]);
  if (stage === 'ready') return <User.Provider value={profile}>{children}</User.Provider>;
  const title = {
    loading: 'Opening Gloss…',
    signin: embedded ? 'Link this extension' : 'Sign in to Gloss',
    offline: 'Unable to open Gloss',
    create: 'Protect your wordbook',
    confirm: 'Keep your recovery key',
    unlock: 'Unlock your wordbook',
  }[stage];
  async function submit(data: FormData) {
    setBusy(true);
    setError('');
    try {
      const value = String(data.get('secret') ?? '');
      if (stage === 'signin') {
        if (embedded) {
          await linkExtension(value);
          apply(await inspectAccount());
        } else {
          if (development) {
            const second = __GLOSS_LOCAL_FRIENDS__ && data.get('local') === 'friend';
            await api(second ? 'local/session/friend' : 'local/session', {});
            notifySignIn();
            apply(await inspectAccount());
            return;
          }
          const { url } = await api<{ url: string }>('auth/google/start', {});
          if (new URL(url).origin !== 'https://accounts.google.com')
            throw new UserError('Invalid sign-in address.');
          // OAuth returns to the home page. Remember only the requested destination.
          if (route() === 'link' || route() === 'account' || route() === 'friends')
            sessionStorage.setItem('glossReturn', route());
          else sessionStorage.removeItem('glossReturn');
          if (invitation()) sessionStorage.setItem('glossInvite', invitation());
          else sessionStorage.removeItem('glossInvite');
          location.assign(url);
        }
      } else if (stage === 'create' && profile) {
        if (value !== data.get('repeat')) throw new UserError('The passphrases do not match.');
        setSetup(await prepareAccount(profile.id, value));
        setStage('confirm');
      } else if (stage === 'confirm' && setup) {
        await setup.finish();
        setSetup(undefined);
        setStage('ready');
      } else if (stage === 'unlock' && profile) {
        await unlockAccount(
          profile.id,
          recovery ? { recoveryKey: value.trim() } : { passphrase: value },
        );
        setStage('ready');
      } else if (stage === 'offline') location.reload();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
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
            void submit(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter));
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
                <input readOnly value={setup?.recoveryKey} onFocus={(e) => e.target.select()} />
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
              {busy
                ? 'Please wait…'
                : stage === 'signin'
                  ? embedded
                    ? 'Link extension'
                    : development
                      ? 'Continue with local account'
                      : 'Sign in with Google'
                  : stage === 'create'
                    ? 'Create recovery key'
                    : stage === 'confirm'
                      ? 'Create wordbook'
                      : stage === 'unlock'
                        ? 'Unlock'
                        : 'Retry'}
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
              onClick={() => void signOut().catch((err) => setError(message(err)))}
            >
              Sign out
            </button>
          )}
        </form>
      </div>
    </main>
  );
}

export function AccountControl({
  active,
  name,
  busy,
}: {
  active: boolean;
  name?: string;
  busy: boolean;
}) {
  const profile = useContext(User);
  const initial = Array.from(name || profile?.email || 'G')[0].toUpperCase();
  return (
    <button
      className="account-button"
      aria-label="Account"
      aria-current={active ? 'page' : undefined}
      title="Account"
      disabled={busy}
      onClick={() => go('account')}
    >
      <b aria-hidden="true" data-initial-letter={initial} />
      <span>Account</span>
    </button>
  );
}

function Pairing({
  busy,
  run,
}: {
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
}) {
  const profile = useContext(User);
  const [pair, setPair] = useState<{ code: string; expires: number }>();
  const [seconds, setSeconds] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!pair) return;
    const tick = () => {
      const left = Math.ceil((pair.expires - Date.now()) / 1000);
      setSeconds(Math.max(0, left));
      if (left <= 0) setPair(undefined);
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [pair]);
  async function generate() {
    const expires = Date.now() + 120000;
    const { code } = await api<{ code: string }>('auth/pair', { owner: profile?.id });
    setSeconds(Math.ceil((expires - Date.now()) / 1000));
    setCopied(false);
    setPair({ code, expires });
  }
  return (
    <section className="card account-block">
      <h2>
        <Puzzle /> Browser extension
      </h2>
      {embedded ? (
        <p>
          {autoConnect
            ? 'This browser connects to your local account automatically.'
            : 'This browser stays connected for up to 30 days.'}{' '}
          Unlock your wordbook again after restarting.
        </p>
      ) : autoConnect ? (
        <p>
          The local extension connects automatically. Open Gloss in your browser toolbar and enter
          your wordbook passphrase.
        </p>
      ) : pair ? (
        <>
          <p>
            Paste this single-use code into the Gloss extension, then unlock your wordbook. Keep the
            code private.
          </p>
          <label>
            Linking code
            <input
              className="pair-code"
              readOnly
              value={pair.code}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <div className="pair-actions">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (Date.now() >= pair.expires) return setPair(undefined);
                  try {
                    await navigator.clipboard.writeText(pair.code);
                    setCopied(true);
                  } catch {
                    throw new UserError('Select the linking code above and copy it manually.');
                  }
                })
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy code'}
            </button>
            <small>
              Expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
            </small>
            <button className="link-btn" onClick={() => setPair(undefined)}>
              Hide code
            </button>
          </div>
        </>
      ) : (
        profile && (
          <ExtensionApproval
            owner={profile.id}
            busy={busy}
            onCode={firefox ? undefined : () => void run(generate)}
          >
            Connect the Gloss extension installed in this browser to {profile.email}. Unlock it
            separately to keep your words private.
          </ExtensionApproval>
        )
      )}
    </section>
  );
}

export function AccountPage({
  library,
  onChange,
  pending,
  setPending,
  progress,
  count,
  backup,
  restore,
  editGoal,
}: {
  library: Library;
  onChange: (next: Library) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
  progress: ReturnType<typeof learningProgress>;
  count: number;
  backup: () => void;
  restore: () => void;
  editGoal: () => void;
}) {
  const profile = useContext(User);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState('');
  const [legacy, setLegacy] = useState<Library>();
  const [error, setError] = useState('');
  const name = library.account?.data.displayName;
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 4500);
    return () => clearTimeout(timer);
  }, [status]);
  async function run(fn: () => Promise<void>) {
    setPending(true);
    setStatus('');
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(message(err));
    } finally {
      setPending(false);
    }
  }
  async function rename(value: string, shared?: string) {
    const account = library.account;
    if (!account) return;
    const displayName = value.trim() || undefined;
    const next = await accessLibrary({
      ...library,
      account: { ...account, data: { ...account.data, displayName } },
    });
    onChange(next);
    setEditing(false);
    if (shared) {
      try {
        const result = await accountApi<SocialResult>('friends', {
          owner: account.ownerId,
          change: { action: 'name', name: shared },
        });
        if (!result.ok) throw new UserError('Could not update Friends.');
      } catch (cause) {
        const reference = cause instanceof UserError ? cause.reference : undefined;
        throw new UserError(
          'Profile saved. Check your name in Friends under Privacy & nudges. We couldn’t confirm that update.',
          'unavailable',
          reference,
        );
      }
    }
    setStatus(shared ? 'Profile and Friends updated.' : 'Profile saved.');
  }
  async function migrate() {
    if (!legacy || !library.account) return;
    const account = library.account;
    const data = { ...account.data };
    if (legacy.legacy) {
      const previous = legacy.legacy;
      data.history = mergeHistory(data.history ?? [], previous.history, 50).filter(
        (item) => item.lookedUpAt > (data.meta.historyClearedAt ?? -1),
      );
      if (previous.settings) {
        data.settings = {
          ...previous.settings,
          ...data.settings,
          googleClientId: undefined,
          autoSync: false,
        };
        if (previous.settings.saveContextSentence === false)
          data.settings.saveContextSentence = false;
      }
    }
    const { merged } = mergeImport(library.savedWords, legacy.savedWords);
    const sessions = mergePractice(
      library.account?.data.practice ?? [],
      await decryptPractice(legacy.practiceVault),
    );
    const next = await accessLibrary(
      {
        ...library,
        account: { ...account, data },
        savedWords: merged,
        stats: mergeStats(library.stats, legacy.stats),
      },
      sessions,
    );
    onChange(next);
    setLegacy(undefined);
    setStatus('Imported. Your previous browser copy is unchanged.');
  }
  return (
    <div className="account-page" data-link={route() === 'link'}>
      <aside>
        <section className="card learner-card">
          <div className="learner-art">
            <Pip mood="happy" />
          </div>
          <div>
            <h2>{name || profile?.email.split('@')[0]}</h2>
            <p>{profile?.email}</p>
            {editing && library.account ? (
              <ProfileEditor
                owner={library.account.ownerId}
                initial={name}
                pending={pending}
                save={(value, shared) => void run(() => rename(value, shared))}
                cancel={() => setEditing(false)}
              />
            ) : (
              <button className="link-btn" disabled={pending} onClick={() => setEditing(true)}>
                <Pencil /> Edit profile
              </button>
            )}
          </div>
          <dl>
            <div>
              <dt>Level {progress.level}</dt>
              <dd>{progress.title}</dd>
            </div>
            <div>
              <dt>Words</dt>
              <dd>{count.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Total XP</dt>
              <dd>{progress.xp.toLocaleString()}</dd>
            </div>
          </dl>
        </section>
        <section className="card account-block">
          <h2>
            <Target /> Daily goal
          </h2>
          <p>
            {progress.todayReviewed} of {library.stats.dailyGoal} reviews today
          </p>
          <button className="link-btn" onClick={editGoal} disabled={pending}>
            Edit daily goal
          </button>
        </section>
      </aside>
      <div className="account-stack">
        <Pairing busy={pending} run={run} />
        {!embedded && profile && <AccountSecurity owner={profile.id} />}
        <section className="card account-block">
          <h2>
            <ShieldCheck /> Wordbook &amp; backups
          </h2>
          <p>
            Gloss encrypts your words and progress before saving them to your account. Keep a
            separate copy with its own passphrase.
          </p>
          <div className="pair-actions">
            <button className="btn" disabled={pending} onClick={backup}>
              <Download /> Encrypted backup
            </button>
            <button className="btn" disabled={pending} onClick={restore}>
              <Upload /> Import file
            </button>
          </div>
          {!legacy ? (
            <button
              className="link-btn"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  const previous = await legacyLibrary();
                  if (
                    previous.savedWords.length ||
                    previous.practiceVault ||
                    previous.stats.totalReviews ||
                    previous.stats.totalLookups ||
                    previous.stats.updatedAt ||
                    previous.legacy?.settings ||
                    previous.legacy?.history.length
                  )
                    setLegacy(previous);
                  else setStatus('No previous wordbook found in this browser.');
                })
              }
            >
              Import previous browser data
            </button>
          ) : (
            <>
              <p>
                Merge {legacy.savedWords.filter((w) => !w.deletedAt).length} previous words, their
                notes and sources, review statistics and practice history
                {embedded ? ', lookup history and settings' : ''} into {profile?.email}? Only
                continue if this browser data belongs to you.
              </p>
              <button className="btn primary" disabled={pending} onClick={() => void run(migrate)}>
                Confirm import
              </button>
              <button className="link-btn" disabled={pending} onClick={() => setLegacy(undefined)}>
                Cancel import
              </button>
            </>
          )}
        </section>
        <section className="card account-block">
          <h2>
            <LockKeyhole /> {embedded ? 'Extension session' : 'Browser session'}
          </h2>
          <p>
            {embedded
              ? 'Signing out disconnects this extension. Your website session stays open.'
              : 'Lock this tab to require your passphrase again. Signing out also ends your web session in this browser.'}
          </p>
          <div className="pair-actions">
            {!embedded && (
              <button className="btn" disabled={pending} onClick={() => location.reload()}>
                Lock this tab
              </button>
            )}
            <button className="link-btn" disabled={pending} onClick={() => void run(signOut)}>
              <LogOut /> Sign out
            </button>
          </div>
        </section>
      </div>
      {status && (
        <p className="toast" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="toast" role="alert">
          {error}{' '}
          <button className="link-btn" onClick={() => setError('')}>
            Dismiss
          </button>
        </p>
      )}
    </div>
  );
}
