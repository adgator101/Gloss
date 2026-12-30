import { studioOrigin } from '../../../../packages/account/src/account.ts';

async function approve(owner: string) {
  const approval = await chrome.runtime.sendMessage({ action: 'prepare_approval', owner });
  if (approval?.status !== 'ready') return approval?.status ?? 'failed';
  const result = await fetch('/v1/auth/pair', {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, installation: approval.installation }),
  });
  if (result.status === 401 || result.status === 409) return 'changed';
  if (result.status === 403) return 'denied';
  if (result.status === 429) return 'limited';
  if (!result.ok) return 'failed';
  const { code } = await result.json();
  return chrome.runtime.sendMessage({ action: 'approve_extension', code });
}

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
      window.postMessage({ type: 'gloss-link-result', status: 'approving' }, location.origin);
      const status = await approve(owner).catch(() => 'failed');
      window.postMessage({ type: 'gloss-link-result', status }, location.origin);
    },
    true,
  );
}
