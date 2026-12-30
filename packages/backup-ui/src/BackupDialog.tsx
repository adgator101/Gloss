import { UserError, userMessage } from '@gloss/core/errors';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, LockKeyhole, X } from 'lucide-react';
import { exportEncryptedVault, importEncryptedVault, type VaultData } from '@gloss/core/vault';
import { downloadFile } from './files.ts';
import './backup.css';

export type BackupAction = 'export' | { content: string };

interface Props {
  action: BackupAction;
  data: VaultData | (() => Promise<VaultData>);
  dark?: boolean;
  notice: string;
  onClose: () => void;
  onRestore: (data: VaultData) => Promise<void>;
}

export function BackupDialog({ action, data, dark, notice, onClose, onRestore }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof exportEncryptedVault>>>();
  const creating = action === 'export';

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const passphrase = String(form.get('secret'));
    setError('');
    setBusy(true);
    try {
      if (creating) {
        if (passphrase !== form.get('confirm')) throw new UserError('Passphrases do not match.');
        setBackup(
          await exportEncryptedVault(typeof data === 'function' ? await data() : data, passphrase),
        );
      } else {
        const credential = recovery ? { recoveryKey: passphrase } : { passphrase };
        const restored = await importEncryptedVault(action.content, credential);
        await onRestore(restored);
        onClose();
      }
    } catch (cause) {
      setError(userMessage(cause, 'Unable to process this backup.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="gloss-backup"
      data-dark={dark}
      aria-labelledby="backup-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="backup-heading">
        {backup ? <KeyRound size={19} /> : <LockKeyhole size={19} />}
        <h2 id="backup-title">
          {backup ? 'Save your recovery key' : creating ? 'Encrypted backup' : 'Unlock backup'}
        </h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {backup ? (
        <div className="backup-fields" aria-live="polite">
          <p>
            This key opens this backup if you forget your passphrase. It appears only here. Keep it
            separate from the file.
          </p>
          <code>{backup.recoveryKey}</code>
          <button
            onClick={() => downloadFile('gloss-recovery-key.txt', backup.recoveryKey, 'text/plain')}
          >
            Save recovery key
          </button>
          <button
            className="backup-primary"
            onClick={() => {
              downloadFile('wordbook.gloss.enc.json', backup.content);
              onClose();
            }}
          >
            Download encrypted backup
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="backup-fields">
          <p>
            {creating
              ? 'Protect your words, notes, review progress and practice history with a unique passphrase.'
              : 'Merge words and study progress into this wordbook. Newer entries take precedence.'}{' '}
            {notice}
          </p>
          <label>
            {recovery ? 'Recovery key' : 'Passphrase'}
            <input
              key={String(recovery)}
              required
              type="password"
              name="secret"
              disabled={busy}
              autoComplete={creating ? 'new-password' : recovery ? 'off' : 'current-password'}
              minLength={creating ? 12 : 1}
              placeholder={creating ? 'At least 12 characters' : undefined}
            />
          </label>
          {creating ? (
            <label>
              Confirm passphrase
              <input
                required
                type="password"
                name="confirm"
                autoComplete="new-password"
                disabled={busy}
              />
            </label>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRecovery(!recovery);
                setError('');
              }}
            >
              {recovery ? 'Use passphrase' : 'Use recovery key'}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="backup-primary" disabled={busy} type="submit">
            {busy ? 'Working…' : creating ? 'Create backup' : 'Unlock and import'}
          </button>
        </form>
      )}
    </dialog>
  );
}
