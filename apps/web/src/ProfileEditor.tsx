import { useEffect, useState } from 'react';
import { friendName } from '@gloss/core/social';
import { accountApi } from '../../../packages/account/src/account.ts';

type Props = {
  owner: string;
  initial?: string;
  pending: boolean;
  save: (name: string, shared?: string) => void;
  cancel: () => void;
};

export function ProfileEditor({ owner, initial, pending, save, cancel }: Props) {
  const [name, setName] = useState(initial ?? '');
  const [shared, setShared] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const [update, setUpdate] = useState(false);
  const proposed = friendName(owner, name);
  const changed = !!shared && shared !== proposed;
  useEffect(() => {
    let active = true;
    void accountApi<{ owner: string; name: string | null }>('friends?view=name')
      .then((result) => {
        if (!active) return;
        if (result.owner === owner) setShared(result.name);
        else setFailed(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [owner]);
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(name, changed && update ? proposed : undefined);
      }}
    >
      <label>
        Display name
        <input
          name="name"
          autoFocus
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Use account name"
        />
      </label>
      {failed ? (
        <small>We couldn’t check Friends. Saving here will only update your account.</small>
      ) : shared === undefined ? (
        <small>Checking your name in Friends…</small>
      ) : shared ? (
        <>
          <small>
            Friends currently see <strong>{shared}</strong>.
          </small>
          {changed && (
            <label className="profile-share">
              <input
                type="checkbox"
                checked={update}
                onChange={(e) => setUpdate(e.target.checked)}
                disabled={pending}
              />
              <span>
                Show <strong>{proposed}</strong> to friends and on invitations too
              </span>
            </label>
          )}
        </>
      ) : (
        <small>
          If you invite a friend, you’ll appear as <strong>{proposed}</strong>. Your email stays
          private.
        </small>
      )}
      <div className="pair-actions">
        <button className="btn primary" disabled={pending}>
          Save profile
        </button>
        <button type="button" className="link-btn" disabled={pending} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
