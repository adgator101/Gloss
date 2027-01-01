import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { CircleCheck, KeyRound, Monitor, Trash2 } from 'lucide-react';
import type { Device } from '@gloss/core/social';
import { UserError, userMessage } from '@gloss/core/errors';
import { api, prepareRotation } from '../../../packages/account/src/account.ts';
import { notifySignIn, signOut } from './webSession.ts';

const approvalErrors = {
  missing:
    'Couldn’t reach the extension. Check that Gloss is installed and enabled, then refresh this tab.',
  denied: 'Extension approval isn’t available for this browser yet.',
  changed: 'Your account changed. Refresh Gloss and confirm the account before connecting.',
  limited: 'Too many attempts. Wait a minute and try again.',
  failed: 'Couldn’t finish connecting. Check your connection and try again.',
};
type ApprovalStatus = 'idle' | 'waiting' | 'approving' | 'linked' | keyof typeof approvalErrors;

// Remember a confirmed approval across the locked screen and account page
// for this tab only. An extension on another device is a separate session.
const Approval = createContext<{
  approved: string | null;
  setApproved: (owner: string | null) => void;
} | null>(null);

export function ApprovalProvider({ children }: { children: ReactNode }) {
  const [approved, setApproved] = useState<string | null>(null);
  return <Approval.Provider value={{ approved, setApproved }}>{children}</Approval.Provider>;
}

export function ExtensionApproval({
  owner,
  children,
  busy,
  onCode,
}: {
  owner: string;
  children: ReactNode;
  busy?: boolean;
  onCode?: () => void;
}) {
  const { approved, setApproved } = useContext(Approval)!;
  const [status, setStatus] = useState<ApprovalStatus>('idle');
  useEffect(() => {
    if (status !== 'waiting' && status !== 'approving') return;
    const timer =
      status === 'waiting'
        ? setTimeout(() => setStatus('missing'), 3000)
        : setTimeout(() => setStatus('failed'), 35000);
    function receive(e: MessageEvent) {
      if (
        e.origin !== location.origin ||
        e.source !== window ||
        e.data?.type !== 'gloss-link-result'
      )
        return;
      const result = e.data.status;
      if (result === 'approving') return setStatus('approving');
      if (result === 'connected') {
        setApproved(owner);
        return setStatus('idle');
      }
      setStatus(
        result === 'linked' || (typeof result === 'string' && Object.hasOwn(approvalErrors, result))
          ? result
          : 'failed',
      );
    }
    window.addEventListener('message', receive);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
    };
  }, [status, owner, setApproved]);
  if (approved === owner)
    return (
      <p className="extension-approved" role="status">
        <CircleCheck aria-hidden />
        <span>
          <strong>Extension connected</strong>Open Gloss in your toolbar and unlock your wordbook.
        </span>
      </p>
    );
  if (status === 'linked')
    return (
      <p role="status">
        This extension is connected to another account. Sign out in the extension to switch.
      </p>
    );
  const pending = status === 'waiting' || status === 'approving';
  return (
    <>
      <p>{children}</p>
      <button
        id="gloss-connect"
        type="button"
        data-owner={owner}
        className="btn primary"
        disabled={busy || pending}
        onClick={() => setStatus('waiting')}
      >
        {pending ? 'Connecting…' : 'Connect extension'}
      </button>
      {status !== 'idle' && !pending && <p role="alert">{approvalErrors[status]}</p>}
      {onCode && !pending && (
        <button className="link-btn" disabled={busy} onClick={onCode}>
          Use a linking code instead
        </button>
      )}
    </>
  );
}

function SupportId({ owner }: { owner: string }) {
  const [feedback, setFeedback] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(owner);
      setFeedback('Support ID copied.');
    } catch {
      setFeedback('Select the ID above and copy it manually.');
    }
  }
  return (
    <details className="support-id" onToggle={() => setFeedback('')}>
      <summary>Find my support ID</summary>
      <p>
        Share this ID only in a private Gloss support case. Keep your passphrase and recovery key
        secret.
      </p>
      <code>{owner}</code>
      <button className="link-btn" type="button" onClick={copy}>
        Copy support ID
      </button>
      {feedback && <small role="status">{feedback}</small>}
    </details>
  );
}

export function AccountSecurity({ owner }: { owner: string }) {
  const { approved, setApproved } = useContext(Approval)!;
  const [devices, setDevices] = useState<Device[]>();
  const [next, setNext] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<'rotate' | 'delete' | 'all'>();
  const [rotation, setRotation] = useState<Awaited<ReturnType<typeof prepareRotation>>>();
  const [recovery, setRecovery] = useState(false);
  const [revision, setRevision] = useState(0);
  const [cursor, setCursor] = useState<{
    id: string;
    owner: string;
    revision: number;
    approved: typeof approved;
  }>();
  const before =
    cursor && cursor.owner === owner && cursor.revision === revision && cursor.approved === approved
      ? cursor.id
      : undefined;
  useEffect(() => {
    let live = true;
    api<{ devices: Device[]; owner: string; next?: string }>(
      before ? 'devices?before=' + encodeURIComponent(before) : 'devices',
    )
      .then((result) => {
        if (!live) return;
        if (result.owner !== owner) throw new UserError('Your account changed. Refresh Gloss.');
        setDevices((prior) => (before ? [...(prior ?? []), ...result.devices] : result.devices));
        setNext(result.next);
        setLoadError('');
      })
      .catch((cause) => {
        if (live) setLoadError(userMessage(cause, 'Could not load devices.'));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [owner, revision, approved, before]);
  function close() {
    setPanel(undefined);
    setRotation(undefined);
    setError('');
    setRecovery(false);
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(userMessage(cause, 'Could not confirm this change. Reload and check your account.'));
    } finally {
      setBusy(false);
    }
  }
  async function submit(data: FormData) {
    if (panel === 'rotate') {
      if (rotation) {
        await rotation.finish();
        notifySignIn();
        location.reload();
        return;
      }
      const current = String(data.get('current'));
      const next = String(data.get('next'));
      if (next !== data.get('repeat')) throw new UserError('The new passphrases do not match.');
      setRotation(
        await prepareRotation(
          owner,
          recovery ? { recoveryKey: current.trim() } : { passphrase: current },
          next,
        ),
      );
      return;
    }
    const result = await api<{ ok: boolean }>('devices', {
      owner,
      action: panel,
      ...(panel === 'delete' ? { confirm: data.get('confirm') } : {}),
    });
    if (!result.ok)
      throw new UserError(
        'For your protection, sign out and sign in again before deleting this account.',
      );
    await signOut();
  }
  return (
    <section className="card account-block account-security">
      <h2>
        <Monitor /> Devices &amp; security
      </h2>
      <SupportId key={owner} owner={owner} />
      <p>Signed-in sessions, newest first. Revoking access takes effect on the next request.</p>
      {loadError && (
        <p role="alert">
          {loadError}{' '}
          <button className="link-btn" disabled={busy} onClick={() => setRevision((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {!loadError && !devices && <p role="status">Checking devices…</p>}
      <ul>
        {devices?.map((d) => (
          <li key={d.id}>
            <div>
              <strong>
                {d.current
                  ? 'This browser'
                  : d.kind === 'extension'
                    ? 'Browser extension'
                    : d.kind === 'web'
                      ? 'Web browser'
                      : 'Earlier session'}
              </strong>
              <small>
                Started {new Date(d.created).toLocaleString()} · Expires{' '}
                {new Date(d.expires).toLocaleDateString()}
              </small>
            </div>
            {!d.current && (
              <button
                className="link-btn"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api('devices', { owner, action: 'revoke', id: d.id });
                    if (d.kind === 'extension') setApproved(null);
                    setRevision((n) => n + 1);
                  })
                }
              >
                Revoke
              </button>
            )}
          </li>
        ))}
      </ul>
      {next && !loadError && (
        <button
          className="link-btn"
          disabled={busy || loading}
          onClick={() => {
            setLoading(true);
            setCursor({ id: next, owner, revision, approved });
          }}
        >
          {loading ? 'Loading…' : 'Show older devices'}
        </button>
      )}
      {!panel ? (
        <div className="pair-actions">
          <button className="btn" disabled={busy} onClick={() => setPanel('rotate')}>
            <KeyRound /> Change passphrase
          </button>
          <button className="link-btn" disabled={busy} onClick={() => setPanel('all')}>
            Sign out everywhere
          </button>
          <button className="link-btn danger" disabled={busy} onClick={() => setPanel('delete')}>
            <Trash2 /> Delete account
          </button>
        </div>
      ) : (
        <form
          key={panel + String(!!rotation)}
          className="editor"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void run(() => submit(data));
          }}
        >
          {panel === 'all' ? (
            <p>
              Sign out of every device, including this one? You’ll need to reconnect your
              extensions.
            </p>
          ) : panel === 'delete' ? (
            <>
              <p>
                This permanently deletes your account, wordbook, progress, friendships and shared
                cards. Downloaded backups and other people’s copies remain. A sign-in within the
                last ten minutes is required.
              </p>
              <label>
                Type DELETE to confirm
                <input name="confirm" required pattern="DELETE" autoComplete="off" />
              </label>
            </>
          ) : rotation ? (
            <>
              <label>
                New recovery key
                <input readOnly value={rotation.recoveryKey} onFocus={(e) => e.target.select()} />
              </label>
              <label className="acknowledge">
                <input type="checkbox" required /> I saved the new recovery key
              </label>
              <p>
                After saving, unlock again with the new passphrase. Your old credentials will no
                longer open this library.
              </p>
            </>
          ) : (
            <>
              <p>
                Replace your passphrase and recovery key together. Other devices will be signed out.
              </p>
              <label>
                {recovery ? 'Current recovery key' : 'Current passphrase'}
                <input
                  key={String(recovery)}
                  name="current"
                  type="password"
                  autoComplete={recovery ? 'off' : 'current-password'}
                  required
                />
              </label>
              <button className="link-btn" type="button" onClick={() => setRecovery(!recovery)}>
                Use {recovery ? 'passphrase' : 'recovery key'}
              </button>
              <label>
                New passphrase
                <input
                  name="next"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                />
              </label>
              <label>
                Repeat new passphrase
                <input name="repeat" type="password" autoComplete="new-password" required />
              </label>
            </>
          )}
          <div className="pair-actions">
            <button className="btn primary" disabled={busy}>
              {busy
                ? 'Working…'
                : panel === 'delete'
                  ? 'Permanently delete'
                  : panel === 'all'
                    ? 'Confirm sign-out'
                    : rotation
                      ? 'Save new credentials'
                      : 'Create new key'}
            </button>
            <button type="button" className="link-btn" disabled={busy} onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
