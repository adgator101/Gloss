import { useCallback, useEffect, useRef, useState } from 'react';
import { UserError, userMessage } from '@gloss/core/errors';
import type { Circle, Page, SocialAction, SocialList, SocialResult } from '@gloss/core/social';
import { accountApi } from '../../../../packages/account/src/account.ts';

const errors = {
  unavailable: 'This invitation or connection is no longer available.',
  daily: 'You can nudge the same friend once every 24 hours.',
  full: 'You have 100 friends or sent requests. Remove one to make room.',
  self: 'That’s your own account. Try a friend’s invitation.',
  friends: 'You’re already friends.',
  pending: 'You’ve already sent a request. Check Sent requests.',
  incoming: 'They’ve already invited you. Check Friend requests.',
};
const success = {
  requests: 'Request settings saved.',
  nudges: 'Nudge settings saved.',
  discovery: 'Email preference saved.',
  name: 'Friends can now see your updated name.',
  link: '',
  invite: 'Friend request sent.',
  email: 'Friend request sent.',
  accept: 'You’re now friends!',
  remove: 'Connection removed.',
  block: 'Blocked. You won’t get new requests from this person.',
  unblock: 'Unblocked. You can send each other requests again.',
  nudge: 'Nudge sent!',
  share: 'Card sent!',
  withdraw: 'Card removed for both of you.',
};

type Change = Exclude<SocialAction, { action: 'preview' }>;
function preferenceChange(change?: Change): Partial<Circle['profile']> | undefined {
  switch (change?.action) {
    case 'requests':
      return { accepts: change.enabled };
    case 'nudges':
      return { nudges: change.enabled };
    case 'discovery':
      return change.enabled ? { discoverable: true, name: change.name } : { discoverable: false };
    case 'name':
      return { name: change.name };
  }
}

async function read<T extends { owner: string }>(owner: string, path: string) {
  const result = await accountApi<T>(path);
  if (result.owner !== owner) throw new UserError('Account changed. Refresh Gloss.');
  return result;
}

export async function previewInvite(owner: string, key: string) {
  const result = await accountApi<SocialResult>('friends', {
    owner,
    change: { action: 'preview', key },
  });
  if (!result.ok || !result.invitation)
    throw new UserError('That invitation is unavailable. Ask your friend for a fresh link.');
  return result.invitation;
}

function append<T extends { id: string }>(page: Page<T>, next: Page<T>) {
  const ids = new Set(page.items.map((item) => item.id));
  return {
    next: next.next,
    items: [...page.items, ...next.items.filter((item) => !ids.has(item.id))],
  };
}

export function useCircle(owner: string) {
  const [data, setData] = useState<Circle>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const error = actionError || refreshError;
  function setError(message: string) {
    setActionError(message);
    setRefreshError('');
  }
  const [notice, setNotice] = useState('');
  const updating = useRef(false);
  const generation = useRef(0);
  const expanded = useRef(false);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const request = ++generation.current;
      const result = await read<{ owner: string; circle: Circle }>(owner, 'friends');
      if (typeof result.circle?.profile?.emailAvailable !== 'boolean')
        throw new UserError(
          'Friends is being updated. You can still save a recap. Try again shortly.',
        );
      if (!signal?.aborted && request === generation.current) {
        setRefreshError('');
        expanded.current = false;
        setData(result.circle);
      }
    },
    [owner],
  );
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const refresh = () => {
      if (document.hidden || updating.current || expanded.current || pending) return;
      pending = true;
      const reading = load(controller.signal);
      const request = generation.current;
      void reading
        .catch((cause) => {
          if (!controller.signal.aborted && request === generation.current)
            setRefreshError(userMessage(cause, 'Could not refresh friends.'));
        })
        .finally(() => {
          pending = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  async function perform(change?: Change, confirmation?: string) {
    if (updating.current) return;
    updating.current = true;
    generation.current++;
    setBusy(true);
    setNotice('');
    setError('');
    const preference = preferenceChange(change);
    if (preference && data) setData({ ...data, profile: { ...data.profile, ...preference } });
    let saved: Extract<SocialResult, { ok: true }> | undefined;
    try {
      if (change) {
        const result = await accountApi<SocialResult>('friends', { owner, change });
        if (!result.ok) {
          if (change.action === 'email' && result.reason === 'unavailable')
            throw new UserError(
              'Can’t send to this address. Check it or share your invitation link instead.',
            );
          throw new UserError(errors[result.reason]);
        }
        saved = result;
      }
      if (data && change?.action === 'link' && saved?.token) {
        setData({
          ...data,
          profile: { ...data.profile, name: change.name, token: saved.token, canReset: true },
        });
      } else if (!preference || !data) {
        await load();
      }
      if (change) setNotice(confirmation ?? success[change.action]);
      return saved ?? { ok: true as const };
    } catch (cause) {
      if (!saved && preference) setData(data);
      setError(
        saved
          ? 'Change saved. Refresh to see your latest friends and cards.'
          : userMessage(
              cause,
              'Could not confirm this change. Refresh your friends before trying again.',
            ),
      );
      return saved;
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  async function more<K extends SocialList>(view: K) {
    const before = data?.[view].next;
    if (!data || !before || updating.current) return;
    updating.current = true;
    setBusy(true);
    setError('');
    const request = ++generation.current;
    try {
      const result = await read<{ owner: string; page: Circle[K] }>(
        owner,
        'friends?view=' + view + '&before=' + encodeURIComponent(before),
      );
      if (request === generation.current) {
        expanded.current = true;
        setData({ ...data, [view]: append<Circle[K]['items'][number]>(data[view], result.page) });
      }
    } catch (cause) {
      setError(userMessage(cause, 'Could not load more. Try again.'));
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }
  return { data, busy, notice, setNotice, error, setError, perform, more };
}
export type CircleState = ReturnType<typeof useCircle>;
