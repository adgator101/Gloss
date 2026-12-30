import './updates.css';
import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { accountApi } from '../../../../packages/account/src/account.ts';
import { Link } from '../Link.tsx';
import type { FriendUpdate } from '@gloss/core/social';

export function FriendNotice({
  owner,
  dismissed,
  dismiss,
}: {
  owner: string;
  dismissed: string;
  dismiss: (id: string) => void;
}) {
  const [notice, setNotice] = useState<FriendUpdate>();
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const result = await accountApi<{ owner: string; update?: FriendUpdate }>(
          'friends?view=updates',
        );
        if (active && result.owner === owner) setNotice(result.update);
      } catch {
        // Practice remains available if the social service is unreachable.
      } finally {
        pending = false;
      }
    }
    const initial = setTimeout(refresh, 200);
    const timer = setInterval(refresh, 120000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [owner]);
  if (!notice || dismissed === notice.id) return null;
  return (
    <div className="friend-update">
      <BellRing aria-hidden />
      <Link to="friends" onClick={() => dismiss(notice.id)}>
        {
          {
            request: 'You have a new friend request',
            nudge: 'A friend nudged you to practice',
            card: 'A friend shared a card with you',
          }[notice.type]
        }{' '}
        · Open Friends
      </Link>
      <button aria-label="Dismiss update" onClick={() => dismiss(notice.id)}>
        <X />
      </button>
    </div>
  );
}
