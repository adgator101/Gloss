import { useContext, useEffect, useState } from 'react';
import { Check, Copy, Puzzle } from 'lucide-react';
import { UserError } from '@gloss/core/errors';
import { api, autoConnect, firefox } from '../../../packages/account/src/account.ts';
import { embedded } from './library.ts';
import { AccountProfile } from './accountProfile.ts';
import { ExtensionApproval } from './AccountSecurity.tsx';

export function ExtensionPairing({
  busy,
  run,
}: {
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
}) {
  const profile = useContext(AccountProfile);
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
