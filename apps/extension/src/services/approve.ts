import {
  extensionLinkId,
  linkExtension,
  identity,
  SignedOut,
  studioOrigin,
} from '../../../../packages/account/src/account.ts';

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function registerApproval() {
  if (!studioOrigin) return;
  const origin = chrome.runtime.getURL('/').slice(0, -1);
  const firefox = origin.startsWith('moz-extension:');
  const pending = new Map<number, string>();

  // Keep the verifier in this background context, scoped to the approving tab.
  // An interrupted exchange can be retried with a fresh click.
  async function prepare(tab: number, owner: string) {
    if (await extensionLinkId()) {
      try {
        const current = await identity();
        return { status: current.id === owner ? 'connected' : 'linked' };
      } catch (error) {
        if (!(error instanceof SignedOut)) throw error;
      }
    }
    if (!firefox) return { status: 'ready' };
    const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    pending.set(tab, verifier);
    setTimeout(() => {
      if (pending.get(tab) === verifier) pending.delete(tab);
    }, 30000);
    return {
      status: 'ready',
      installation: { origin, challenge: base64Url(new Uint8Array(digest)) },
    };
  }
  async function approve(tab: number, code: string) {
    const verifier = pending.get(tab);
    pending.delete(tab);
    if (firefox && !verifier) return 'failed';
    if (await extensionLinkId()) return 'linked';
    await linkExtension(code, verifier);
    return 'connected';
  }

  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    const tab = sender.tab?.id;
    if (
      (request?.action !== 'approve_extension' && request?.action !== 'prepare_approval') ||
      sender.id !== chrome.runtime.id ||
      tab === undefined ||
      sender.frameId !== 0 ||
      !sender.url ||
      new URL(sender.url).origin !== studioOrigin
    )
      return false;
    if (request.action === 'prepare_approval' && typeof request.owner === 'string') {
      void prepare(tab, request.owner).then(respond, () => respond(null));
      return true;
    }
    if (
      request.action !== 'approve_extension' ||
      typeof request.code !== 'string' ||
      !/^[\w-]{32}$/.test(request.code)
    )
      return false;
    void approve(tab, request.code).then(respond, () => respond('failed'));
    return true;
  });
}
