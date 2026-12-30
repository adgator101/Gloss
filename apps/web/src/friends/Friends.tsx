import { distinguish } from './labels.ts';
import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Settings2, UserPlus } from 'lucide-react';
import type { learningProgress } from '@gloss/core';
import { friendName, periods } from '@gloss/core/social';
import { Modal } from '../Dialogs.tsx';
import { MedalShelf } from '../Medals.tsx';
import { onNavigate, route, routeHref } from '../route.ts';
import { Recaps } from './Recaps.tsx';
import { PosterView, type Activity, type RecapOptions } from './PosterView.tsx';
import { Contacts, ManageFriend, Welcome, type Manage } from './Contacts.tsx';
import { Moments, SharedCard } from './Moments.tsx';
import { InviteDialog } from './InviteDialog.tsx';
import { Preferences } from './Preferences.tsx';
import { useCircle } from './useCircle.ts';
import { hasHighlights, initialCard, makeRecap } from './recap.ts';
import { invitation } from './invite.ts';
import './friends.css';
import './friendDialogs.css';
import './recaps.css';

type Dialog =
  | { kind: 'invite'; key?: string }
  | { kind: 'preferences' }
  | { kind: 'view'; id: string }
  | ({ kind: 'manage' } & Manage)
  | ({ kind: 'recap' } & RecapOptions);

function entryDialog(): Dialog | undefined {
  const key = invitation();
  if (key) return { kind: 'invite', key };
  if (/^#(friends\?)?recap=/.test(location.hash))
    return { kind: 'recap', ...initialCard(location.hash) };
}

const titles = {
  invite: 'Add friend',
  preferences: 'Privacy & nudges',
  view: 'Shared card',
  manage: 'Manage friendship',
  recap: 'Share recap',
};

export function Friends({
  owner,
  displayName,
  stats,
  log,
  now,
  progress,
}: Activity & {
  owner: string;
  displayName?: string;
  progress: ReturnType<typeof learningProgress>;
}) {
  const circle = useCircle(owner);
  const { data, busy, perform, notice, setNotice, error, setError } = circle;
  const [dialog, setDialog] = useState<Dialog | undefined>(entryDialog);
  useEffect(
    () =>
      onNavigate(() => {
        if (route() === 'friends') setDialog(entryDialog());
      }),
    [],
  );
  const friends = distinguish(data?.friends.filter((f) => f.status === 'friends') ?? []);
  const empty = data && !data.friends.length && !data.requests.items.length;
  const accountName = friendName(owner, displayName);
  const name = data?.profile.name ?? accountName;
  const entry =
    dialog?.kind === 'view' ? data?.cards.items.find((c) => c.id === dialog.id) : undefined;
  const person = friends.find((f) => f.id === entry?.friendship);
  const activity = { stats, log, now };
  const cards = useMemo(
    () => periods.map((period) => makeRecap(stats, log, now, period, false)),
    [stats, log, now],
  );

  function open(next: Dialog) {
    if (data) setError('');
    setNotice('');
    setDialog(next);
  }
  function close() {
    setDialog(undefined);
    if (entryDialog()) history.replaceState(null, '', routeHref('friends'));
  }
  function share(recipient?: string) {
    open({ kind: 'recap', period: cards.find(hasHighlights)?.period ?? 'today', recipient });
  }
  const invite = () => open({ kind: 'invite' });
  const alert = error && (
    <div className="friend-notice" role="alert">
      {error}
      <div className="friend-actions">
        <button disabled={busy} onClick={() => void perform()}>
          Try refreshing
        </button>
        {data && <button onClick={() => setError('')}>Dismiss</button>}
      </div>
    </div>
  );
  return (
    <div className="friends-page">
      <div className="page-heading friends-heading">
        <h1>Friends</h1>
        <div className="friend-actions">
          <button
            className="btn icon"
            onClick={() => void perform()}
            aria-label="Refresh friends"
            title="Refresh friends"
            disabled={busy}
          >
            <RefreshCw />
          </button>
          <button
            className="btn icon"
            aria-label="Privacy & nudges"
            title="Privacy & nudges"
            disabled={busy || !data}
            onClick={() => open({ kind: 'preferences' })}
          >
            <Settings2 />
            <span>Privacy &amp; nudges</span>
          </button>
          {data && !empty && (
            <button className="btn primary" onClick={invite} disabled={busy}>
              <UserPlus />
              Add friend
            </button>
          )}
        </div>
      </div>
      {!dialog && alert}
      <div className="friends-layout">
        <div className="friends-main">
          {!data && !error && <p role="status">Loading friends…</p>}
          {empty && <Welcome invite={invite} />}
          <Contacts
            {...{ circle, friends, now, share }}
            manage={(item) => open({ kind: 'manage', ...item })}
          />
          <Moments {...{ circle, friends, now, share }} view={(id) => open({ kind: 'view', id })} />
          <MedalShelf progress={progress} />
        </div>
        <Recaps cards={cards} open={(period) => open({ kind: 'recap', period })} />
      </div>
      {!dialog && notice && !error && (
        <p className="toast" role="status">
          {notice}
        </p>
      )}
      {dialog && (
        <Modal
          key={dialog.kind}
          title={
            dialog.kind === 'invite' && dialog.key
              ? 'Friend invitation'
              : dialog.kind === 'manage' && dialog.request
                ? 'Manage request'
                : titles[dialog.kind]
          }
          className={'friends-dialog dialog-' + dialog.kind}
          busy={busy}
          onClose={close}
        >
          {dialog.kind === 'invite' && (
            <InviteDialog {...{ circle, owner, name, close }} initial={dialog.key} />
          )}
          {dialog.kind === 'preferences' && <Preferences {...{ circle, name, accountName }} />}
          {dialog.kind === 'manage' && (
            <ManageFriend
              {...{ circle, close }}
              contact={dialog.contact}
              request={dialog.request}
            />
          )}
          {dialog.kind === 'recap' && (
            <PosterView {...{ circle, friends, close, ...activity }} initial={dialog} />
          )}
          {dialog.kind === 'view' && (
            <SharedCard {...{ circle, entry, person, close }} reply={share} />
          )}
          {alert}
          {notice && !error && (
            <p role="status" className="setting-saved">
              {notice}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
