import { useEffect, useState } from 'react';
import {
  extensionPage,
  lockWebSession,
  logoutAccount,
} from '../../../packages/account/src/account.ts';

type Change = 'closing' | 'retry' | 'changed';
const local = new EventTarget();
let tabs: BroadcastChannel | undefined;

// Signals carry no account data. A session change always rechecks the server.
export function notifySignIn() {
  tabs?.postMessage('changed');
}

function announce(change: Change) {
  tabs?.postMessage(change);
  local.dispatchEvent(new MessageEvent('message', { data: change }));
}

export async function signOut() {
  if (extensionPage) return logoutAccount();
  announce('closing');
  try {
    await logoutAccount();
    announce('changed');
  } catch {
    announce('retry');
  }
}

export function useWebSession() {
  const [closing, setClosing] = useState<'closing' | 'retry'>();
  useEffect(() => {
    if (extensionPage) return;
    let timer: number | undefined;
    const receive = (event: Event) => {
      const change = (event as MessageEvent).data;
      if (change === 'changed') {
        lockWebSession();
        location.reload();
        return;
      }
      if (change !== 'closing' && change !== 'retry') return;
      lockWebSession();
      setClosing(change);
      window.clearTimeout(timer);
      // The initiating tab can disappear before it reports the server response.
      if (change === 'closing') timer = window.setTimeout(() => setClosing('retry'), 22_000);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    if (typeof BroadcastChannel !== 'undefined') {
      tabs = new BroadcastChannel('gloss-session');
      tabs.addEventListener('message', receive);
    }
    local.addEventListener('message', receive);
    window.addEventListener('pageshow', restore);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', restore);
      local.removeEventListener('message', receive);
      tabs?.close();
      tabs = undefined;
    };
  }, []);
  return closing;
}
