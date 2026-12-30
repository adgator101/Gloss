import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { CircleUserRound, LockKeyhole } from 'lucide-react';
import { decryptPractice, mergeHistory, mergeImport, mergePractice, mergeStats } from '@gloss/core';
import {
  api,
  identity,
  inspectAccount,
  prepareAccount,
  unlockAccount,
  logoutAccount,
  linkExtension,
  localBuild,
  studioOrigin,
  SignedOut,
  ACCOUNT_CHANGE,
  type Profile,
} from '../../../packages/account/src/account.ts';
import { encryptPractice } from '../../../packages/account/src/journal.ts';
import { accessLibrary, legacyLibrary, embedded, type Library } from './library.ts';
import { Modal } from './Dialogs.tsx';

const User = createContext<Profile | null>(null);
type Stage = 'loading' | 'signin' | 'create' | 'confirm' | 'unlock' | 'ready' | 'offline';
const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'Unable to reach Gloss.';

export function AccountGate({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof prepareAccount>>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [development, setDevelopment] = useState(false);
  function apply(state: Awaited<ReturnType<typeof inspectAccount>>) {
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
        !(changes.glossAccount as chrome.storage.StorageChange).newValue
      )
        reset();
    };

    const inspect = () =>
      inspectAccount().catch(async (err) => {
        if (!embedded || !localBuild || !(err instanceof SignedOut)) throw err;
        await linkExtension().catch(() => {
          throw err;
        });
        return inspectAccount();
      });
    void inspect()
      .then((state) => {
        if (live) apply(state);
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof SignedOut) {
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
            await api('local/session', {});
            apply(await inspectAccount());
            return;
          }
          const { url } = await api<{ url: string }>('auth/google/start', {});
          if (new URL(url).origin !== 'https://accounts.google.com')
            throw new Error('Invalid sign-in address.');
          location.assign(url);
        }
      } else if (stage === 'create' && profile) {
        if (value !== data.get('repeat')) throw new Error('The passphrases do not match.');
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
      <img width="44" height="44" alt="" src="./favicon.svg" />
      <h1>{title}</h1>
      {profile && <p>{profile.email}</p>}
      <form
        className="editor"
        key={stage}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        {stage === 'signin' &&
          (embedded ? (
            <>
              <p>
                Sign in on the web and choose <strong>Account → Link extension</strong>. Paste the
                single-use code here.
              </p>
              <a
                className="link-btn"
                target="_blank"
                rel="noopener noreferrer"
                href={studioOrigin + '/'}
              >
                Get a code
              </a>
              <label>
                Linking code
                <input required autoComplete="off" name="secret" type="password" />
              </label>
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
                type="password"
                minLength={12}
                required
                autoComplete="new-password"
              />
            </label>
            <label>
              Confirm passphrase
              <input name="repeat" type="password" required autoComplete="new-password" />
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
                type="password"
                name="secret"
                autoComplete={recovery ? 'off' : 'current-password'}
                required
              />
            </label>
            <button type="button" className="link-btn" onClick={() => setRecovery(!recovery)}>
              Use {recovery ? 'passphrase' : 'recovery key'}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {stage !== 'loading' && (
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
        {profile && (
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => void logoutAccount().catch((err) => setError(message(err)))}
          >
            Sign out
          </button>
        )}
      </form>
    </main>
  );
}

export function AccountControl({
  library,
  onChange,
  busy,
}: {
  library: Library;
  onChange: (next: Library) => void;
  busy: boolean;
}) {
  const profile = useContext(User);
  // The extension sends people here for a linking code.
  const [visible, setVisible] = useState(() => !embedded && location.hash === '#link');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [code, setCode] = useState('');
  const [legacy, setLegacy] = useState<Library>();
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(''), 120000);
    return () => clearTimeout(timer);
  }, [code]);
  async function run(fn: () => Promise<void>) {
    setPending(true);
    setStatus('');
    try {
      await fn();
    } catch (err) {
      setStatus(message(err));
    } finally {
      setPending(false);
    }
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
    const next = await accessLibrary({
      ...library,
      account: { ...account, data },
      savedWords: merged,
      stats: mergeStats(library.stats, legacy.stats),
      practiceVault: await encryptPractice(sessions),
    });
    onChange(next);
    setLegacy(undefined);
    setStatus('Imported. Your previous browser copy is unchanged.');
  }
  return (
    <>
      <button aria-label="Account" onClick={() => setVisible(true)} disabled={busy}>
        <CircleUserRound />
        <span>Account</span>
      </button>
      {visible && (
        <Modal
          title="Gloss account"
          busy={pending}
          onClose={() => {
            setVisible(false);
            setCode('');
            setLegacy(undefined);
            setStatus('');
          }}
        >
          <div className="cloud-settings">
            <strong>{profile?.email}</strong>
            <p>
              <LockKeyhole size={15} className="inline" /> Your wordbook is encrypted and saved to
              your account. An internet connection is required.
            </p>
            {!embedded &&
              (code ? (
                <>
                  <p>
                    Paste this code into the Gloss extension within two minutes. Never share it.
                  </p>
                  <label>
                    Linking code
                    <input
                      className="pair-code"
                      readOnly
                      value={code}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                </>
              ) : (
                <button
                  className="btn"
                  disabled={pending}
                  onClick={() =>
                    void run(async () =>
                      setCode((await api<{ code: string }>('auth/pair', {})).code),
                    )
                  }
                >
                  Link extension
                </button>
              ))}
            {!legacy ? (
              <button
                className="btn"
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
                <button
                  className="btn primary"
                  disabled={pending}
                  onClick={() => void run(migrate)}
                >
                  Confirm import
                </button>
              </>
            )}
            {status && <p role="status">{status}</p>}
            <button className="link-btn" disabled={pending} onClick={() => void run(logoutAccount)}>
              Sign out
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
