import { studioOrigin } from '../../../../packages/account/src/account.ts';

// Only the top-level Gloss site can approve. The website receives a status,
// never the pairing code, bearer or device key.
export function listenForApproval() {
  if (window !== window.top || location.origin !== studioOrigin) return;
  document.addEventListener(
    'click',
    async (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('button#gloss-connect');
      if (!button || button.disabled || !['/account', '/link'].includes(location.pathname)) return;
      const owner = button.dataset.owner;
      if (!owner) return;
      let status = 'failed';
      try {
        const result = await fetch('/v1/auth/pair', {
          method: 'POST',
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner }),
        });
        if (result.ok) {
          const { code } = await result.json();
          status = await chrome.runtime.sendMessage({ action: 'approve_extension', code });
        }
      } catch {
        status = 'failed';
      }
      window.postMessage({ type: 'gloss-link-result', status }, location.origin);
    },
    true,
  );
}
