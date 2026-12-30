import { useCallback, useEffect, useRef, useState } from 'react';
import { UserError, userMessage } from '@gloss/core/errors';
import type { Circle, Page, SocialAction, SocialList, SocialResult } from '@gloss/core/social';
import { accountApi } from '../../../../packages/account/src/account.ts';

const errors = {
  taken: 'That handle is taken. Try a different one.',
  unavailable: 'This action is unavailable. Check the handle or refresh your friends.',
  daily: 'You can nudge the same friend once every 24 hours.',
  full: 'Your friend list is full. Remove a sent request or friend to make room.',
};
const success = {
  join: 'Your handle is ready.',
  requests: 'Request settings saved.',
  nudges: 'Nudge settings saved.',
  invite: 'Friend request sent.',
  accept: 'You’re now friends!',
  remove: 'Connection removed.',
  block: 'Blocked. You won’t get new requests from this person.',
  unblock: 'Unblocked. You can send each other requests again.',
  nudge: 'Nudge sent!',
  share: 'Card sent!',
  withdraw: 'Card removed for both of you.',
};

async function read<T extends { owner: string }>(owner: string, path: string) {
  const result = await accountApi<T>(path);
  if (result.owner !== owner) throw new UserError('Account changed. Refresh Gloss.');
  return result;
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
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const updating = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    const result = await read<{ owner: string; circle: Circle }>(owner, 'friends');
    if (request === generation.current) setData(result.circle);
  }, [owner]);
  useEffect(() => {
    const refresh = () => {
      if (updating.current) return;
      void load().catch((cause) => setError(userMessage(cause, 'Could not refresh friends.')));
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
    };
  }, [load]);

  async function perform(change?: SocialAction) {
    if (updating.current) return false;
    updating.current = true;
    generation.current++;
    setBusy(true);
    setNotice('');
    setError('');
    const preference = change?.action === 'nudges' || change?.action === 'requests';
    if (preference && data?.profile) {
      const key = change.action === 'nudges' ? 'nudges' : 'accepts';
      setData({ ...data, profile: { ...data.profile, [key]: change.enabled } });
    }
    let saved = false;
    try {
      if (change) {
        const result = await accountApi<SocialResult>('friends', { owner, change });
        if (!result.ok) throw new UserError(errors[result.reason]);
        saved = true;
      }
      await load();
      if (change) setNotice(success[change.action]);
      return true;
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
      if (request === generation.current)
        setData({ ...data, [view]: append<Circle[K]['items'][number]>(data[view], result.page) });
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
