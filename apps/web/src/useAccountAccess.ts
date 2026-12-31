import { useEffect, useState } from 'react';
import { UserError, userMessage } from '@gloss/core/errors';
import { invitation } from './friends/invite.ts';
import { embedded } from './library.ts';
import { go, route } from './route.ts';
import { notifySignIn } from './webSession.ts';
import {
  api,
  identity,
  inspectAccount,
  prepareAccount,
  unlockAccount,
  extensionSignOutWarning,
  linkExtension,
  autoConnect,
  SignedOut,
  ACCOUNT_CHANGE,
  type Profile,
} from '../../../packages/account/src/account.ts';

declare const __GLOSS_LOCAL_FRIENDS__: boolean;

type Access =
  | { stage: 'loading' | 'offline' }
  | { stage: 'signin'; development: boolean }
  | Awaited<ReturnType<typeof inspectAccount>>
  | { stage: 'confirm'; profile: Profile; setup: Awaited<ReturnType<typeof prepareAccount>> };

function isReturnPage(page: string | null) {
  return page === 'link' || page === 'account' || page === 'friends';
}

function restoreDestination() {
  if (!embedded && location.hash === '#sync') {
    const page = sessionStorage.getItem('glossReturn');
    const invited = sessionStorage.getItem('glossInvite');
    sessionStorage.removeItem('glossInvite');
    sessionStorage.removeItem('glossReturn');
    go(isReturnPage(page) ? page : 'today', {
      replace: true,
    });
    if (page === 'friends' && invited)
      history.replaceState(null, '', '/friends#invite=' + encodeURIComponent(invited));
    notifySignIn();
  }
}

async function beginGoogleSignIn() {
  const { url } = await api<{ url: string }>('auth/google/start', {});
  if (new URL(url).origin !== 'https://accounts.google.com')
    throw new UserError('Invalid sign-in address.');
  const page = route();
  const invite = invitation();
  if (isReturnPage(page)) sessionStorage.setItem('glossReturn', page);
  else sessionStorage.removeItem('glossReturn');
  if (invite) sessionStorage.setItem('glossInvite', invite);
  else sessionStorage.removeItem('glossInvite');
  location.assign(url);
}

export function useAccountAccess() {
  const [access, setAccess] = useState<Access>({ stage: 'loading' });
  const profile = 'profile' in access ? access.profile : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function apply(state: Awaited<ReturnType<typeof inspectAccount>>) {
    restoreDestination();
    setAccess(state);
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
          setAccess({ stage: 'signin', development: err.development });
          if (location.hash === '#sync-error')
            setError('Google sign-in did not finish. Please try again.');
        } else {
          setAccess({ stage: 'offline' });
          setError(userMessage(err, 'Unable to reach Gloss.'));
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
  async function submit(data: FormData, recovery: boolean) {
    setBusy(true);
    setError('');
    try {
      const value = String(data.get('secret') ?? '');

      if (access.stage === 'signin') {
        if (embedded) await linkExtension(value);
        else if (access.development) {
          const second = __GLOSS_LOCAL_FRIENDS__ && data.get('local') === 'friend';
          await api(second ? 'local/session/friend' : 'local/session', {});
          notifySignIn();
        } else {
          await beginGoogleSignIn();
          return;
        }
        apply(await inspectAccount());
      } else if (access.stage === 'create') {
        if (value !== data.get('repeat')) throw new UserError('The passphrases do not match.');
        const setup = await prepareAccount(access.profile.id, value);
        setAccess({ stage: 'confirm', profile: access.profile, setup });
      } else if (access.stage === 'confirm') {
        await access.setup.finish();
        setAccess({ stage: 'ready', profile: access.profile });
      } else if (access.stage === 'unlock') {
        await unlockAccount(
          access.profile.id,
          recovery ? { recoveryKey: value.trim() } : { passphrase: value },
        );
        setAccess({ stage: 'ready', profile: access.profile });
      } else if (access.stage === 'offline') location.reload();
    } catch (err) {
      setError(userMessage(err, 'Unable to reach Gloss.'));
    } finally {
      setBusy(false);
    }
  }
  return { access, profile, busy, error, setError, submit };
}
