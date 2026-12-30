import { UserError, userMessage } from '@gloss/core/errors';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import {
  Cloud,
  CloudAlert,
  CloudCheck,
  CloudOff,
  Download,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { createSyncKey, getVaultBinding, openSyncPayload, type DriveSnapshot } from '@gloss/core';
import { downloadFile } from '@gloss/backup-ui/files';
import { Modal } from './Dialogs.tsx';
import {
  activate,
  cloudStatus,
  inspect,
  lock,
  login,
  logout,
  syncLibrary,
  type CloudStatus,
} from './cloud.ts';
import { embedded, type Library } from './library.ts';

interface Props {
  onChange: (data: Library) => void;
  paused: boolean;
  saved: number;
}

export function DriveControl({ onChange, paused, saved }: Props) {
  const [visible, setVisible] = useState(() => ['#sync', '#sync-error'].includes(location.hash));
  const [status, setStatus] = useState<CloudStatus>();
  const [error, setError] = useState(
    location.hash === '#sync-error' ? 'Google sign-in did not finish. Try again.' : '',
  );
  const [remote, setRemote] = useState<DriveSnapshot>();
  const [pending, setPending] = useState<Awaited<ReturnType<typeof createSyncKey>>>();
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<number>();
  const running = useRef(false);
  const user = status?.user;

  const publish = useEffectEvent((data: Library) => {
    if (!paused) onChange(data);
  });
  async function perform(fn: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (cause) {
      setError(userMessage(cause, 'Could not sync. Your local wordbook is still available.'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const automatic = useEffectEvent(async () => {
    if (paused || visible || running.current) return;
    // Stay entirely local until the user opens Drive settings or links a vault.
    if (!embedded && !(await getVaultBinding())) return;
    const current = await cloudStatus();
    setStatus(current);
    const profile = current.user;
    if (!current.auto || !profile || !current.unlocked) return;
    await perform(async () => {
      const next = await syncLibrary(profile.id);
      publish(next);
      setLast(Date.now());
    });
  });

  useEffect(() => {
    if (visible) {
      if (location.hash.startsWith('#sync')) history.replaceState(null, '', location.pathname);
      void cloudStatus()
        .then(setStatus)
        .catch(() => setError('Could not read sync settings.'));
    }
  }, [visible]);

  const trigger = embedded ? 0 : saved;
  const canRun = !paused && !visible;
  useEffect(() => {
    if (!canRun) return;
    // The extension worker already listens for changes. Hosted Studio has its
    // own debounced uploads, plus a pull when returning to the tab.
    let timer: number;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (running.current) {
          schedule();
          return;
        }
        void automatic().catch(() => setError('Drive is unavailable. Changes stay local.'));
      }, 1200);
    };
    schedule();
    window.addEventListener('online', schedule);
    window.addEventListener('focus', schedule);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', schedule);
      window.removeEventListener('focus', schedule);
    };
  }, [trigger, canRun]);

  function close() {
    setRemote(undefined);
    setPending(undefined);
    setRecovery(false);
    setVisible(false);
  }

  async function sync() {
    if (!user) return;
    onChange(await syncLibrary(user.id));
    setLast(Date.now());
    setStatus(await cloudStatus());
  }

  async function enable(key: Parameters<typeof activate>[0], version?: string) {
    await activate(key, version);
    setStatus(await cloudStatus());
    setRemote(undefined);
    setPending(undefined);
    await sync();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const passphrase = String(values.get('passphrase'));
    if (!remote || !user) return;
    void perform(async () => {
      if (remote.format === 'encrypted') {
        if (!remote.content) throw new UserError('Drive did not return the encrypted vault.');
        const credential = recovery ? { recoveryKey: passphrase } : { passphrase };
        const { key } = await openSyncPayload(remote.content, user.id, credential);
        await enable(key);
      } else {
        if (passphrase !== values.get('confirm')) throw new UserError('Passphrases do not match.');
        setPending(await createSyncKey(user.id, passphrase));
      }
    });
  }

  const Icon = error
    ? CloudAlert
    : busy
      ? RefreshCw
      : status?.unlocked
        ? CloudCheck
        : status?.linked
          ? CloudOff
          : Cloud;
  const synced = last ?? status?.lastSynced;
  return (
    <>
      <button
        type="button"
        aria-label="Drive sync"
        title={error || 'Google Drive sync'}
        className={'btn cloud-btn' + (error ? ' danger' : '')}
        onClick={() => setVisible(true)}
      >
        <Icon />
        <span>
          {busy
            ? 'Syncing…'
            : status?.unlocked
              ? 'Encrypted sync'
              : status?.remembered
                ? 'Sign in to sync'
                : status?.linked
                  ? 'Sync locked'
                  : 'Drive sync'}
        </span>
      </button>
      {visible && (
        <Modal title="Google Drive sync" onClose={close} busy={busy}>
          <div className="cloud-settings">
            <div className="cloud-intro">
              <ShieldCheck />
              <div>
                <strong>
                  {user?.email ?? (embedded ? 'Extension wordbook' : 'Local wordbook')}
                </strong>
                <p>
                  {embedded
                    ? 'The app and the popup share your words on this device.'
                    : 'Your wordbook is stored in this browser.'}
                </p>
              </div>
            </div>
            {!status && !error && <p>Checking connection…</p>}
            {status && !status.configured && (
              <>
                <p>
                  Google sign-in is unavailable on this installation. Open Gloss from the extension
                  to work directly with captured words, or import a backup here.
                </p>
                <p>
                  For a self-hosted copy, configure the Google web client and session key described
                  in the project README.
                </p>
              </>
            )}
            {status?.configured && !user && (
              <>
                {embedded && status.auto && !status.linked && (
                  <p>
                    Auto-sync is already on. Turn it off in the extension settings before signing in
                    if you want to prevent unencrypted uploads during setup.
                  </p>
                )}
                <p>
                  Connect your private Drive app folder to sync across devices. You’ll choose a
                  passphrase or unlock an existing vault before encrypted sync begins.
                </p>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await login();
                      setStatus(await cloudStatus());
                    })
                  }
                >
                  Sign in with Google
                </button>
              </>
            )}
            {status?.remembered && !status.unlocked && (
              <>
                <p>A local sync key is still saved on this device.</p>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await lock();
                      setStatus(await cloudStatus());
                    })
                  }
                >
                  <LockKeyhole />
                  Lock sync
                </button>
              </>
            )}
            {user && pending && (
              <>
                <strong>Save your recovery key</strong>
                <p>
                  This key unlocks your Drive wordbook if you forget your passphrase. Keep a
                  separate copy. It appears only during setup.
                </p>
                <code>{pending.recoveryKey}</code>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    downloadFile('gloss-recovery-key-drive.txt', pending.recoveryKey, 'text/plain')
                  }
                >
                  <Download />
                  Save recovery key
                </button>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void perform(() => enable(pending.key, remote?.version))}
                >
                  Enable encrypted sync
                </button>
              </>
            )}
            {user && !pending && remote && (
              <form className="editor" onSubmit={submit}>
                {remote.format === 'legacy' && (
                  <p>
                    Gloss will merge both wordbooks and replace the current unencrypted Drive file.
                    Earlier copies may remain in Drive history. Update your other extensions before
                    syncing again.
                  </p>
                )}
                <p>
                  {remote.format === 'encrypted'
                    ? 'Unlock the existing Drive vault to merge your words.'
                    : 'Choose a passphrase for your Drive vault.'}{' '}
                  This browser remembers a local encryption key until you lock sync or sign out.
                  Local words remain readable.
                </p>
                <label>
                  {recovery ? 'Recovery key' : 'Sync passphrase'}
                  <input
                    key={String(recovery)}
                    required
                    name="passphrase"
                    type="password"
                    minLength={remote.format === 'encrypted' ? 1 : 12}
                    placeholder={
                      remote.format === 'encrypted' ? undefined : 'At least 12 characters'
                    }
                    autoComplete={remote.format === 'encrypted' ? 'off' : 'new-password'}
                  />
                </label>
                {remote.format === 'encrypted' ? (
                  <button
                    className="btn"
                    disabled={busy}
                    type="button"
                    onClick={() => {
                      setRecovery(!recovery);
                      setError('');
                    }}
                  >
                    {recovery ? 'Use passphrase' : 'Use recovery key'}
                  </button>
                ) : (
                  <label>
                    Confirm passphrase
                    <input name="confirm" required type="password" autoComplete="new-password" />
                  </label>
                )}
                <button className="btn primary" disabled={busy}>
                  {remote.format === 'encrypted' ? 'Unlock and sync' : 'Create recovery key'}
                </button>
              </form>
            )}
            {user && !remote && !pending && (
              <>
                {status?.mismatch ? (
                  <p role="alert">
                    This wordbook is linked to a different Google account. Sign out and use the
                    original account or a separate browser profile.
                  </p>
                ) : status?.unlocked ? (
                  <>
                    <strong>Encrypted sync is unlocked</strong>
                    <p>
                      {synced ? 'Last synced ' + new Date(synced).toLocaleString() + '. ' : ''}
                      {embedded
                        ? 'Manage automatic uploads in the extension’s Settings.'
                        : 'Changes sync automatically while Gloss is open and signed in.'}{' '}
                      Locking pauses cloud transfers and removes the local sync key.
                    </p>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => void perform(sync)}
                    >
                      <RefreshCw />
                      Sync now
                    </button>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          await lock();
                          setStatus(await cloudStatus());
                        })
                      }
                    >
                      <LockKeyhole />
                      Lock sync
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {status?.linked
                        ? 'Drive sync is locked on this device.'
                        : embedded
                          ? 'The beta extension can sync without encryption. Set up a Drive vault to encrypt your wordbook, settings, history and reviews before upload.'
                          : 'Only encrypted wordbooks can sync to this device.'}
                    </p>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => void perform(async () => setRemote(await inspect(user.id)))}
                    >
                      <LockKeyhole />
                      {status?.linked ? 'Unlock sync' : 'Set up encrypted sync'}
                    </button>
                  </>
                )}
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      try {
                        await logout();
                      } finally {
                        setLast(undefined);
                        setStatus(await cloudStatus());
                      }
                    })
                  }
                >
                  Sign out
                </button>
              </>
            )}
            {busy && <p role="status">Working…</p>}
            {error && <p role="alert">{error}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
