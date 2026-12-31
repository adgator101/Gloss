import { accounts, extensionPage, studioOrigin } from './account.ts';

declare const __GLOSS_DIAGNOSTICS__: boolean;

// Do not inspect the exception or subscribe to events from visited pages.
export function monitorClient(surface: 'studio' | 'extension' | 'worker') {
  if (typeof __GLOSS_DIAGNOSTICS__ === 'undefined' || !__GLOSS_DIAGNOSTICS__ || !accounts) return;
  let next = 0;
  async function send(kind: 'error' | 'rejection') {
    if (Date.now() < next) return;
    next = Date.now() + 60000;
    try {
      const grant = extensionPage
        ? ((await chrome.storage.session.get('glossAccount')).glossAccount as
            | { token: string }
            | undefined)
        : undefined;
      if (extensionPage && (!grant || !studioOrigin)) return;
      await fetch((extensionPage ? studioOrigin : '') + '/v1/diagnostics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(grant ? { Authorization: 'Bearer ' + grant.token } : {}),
        },
        credentials: extensionPage ? 'omit' : 'same-origin',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        body: JSON.stringify({ surface, kind }),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      /* Reporting must never generate another report. */
    }
  }
  globalThis.addEventListener('error', () => void send('error'));
  globalThis.addEventListener('unhandledrejection', () => void send('rejection'));
}
