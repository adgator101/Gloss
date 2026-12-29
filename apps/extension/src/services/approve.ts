import {
  extensionLinkId,
  linkExtension,
  studioOrigin,
} from '../../../../packages/account/src/account.ts';

export function registerApproval() {
  if (!studioOrigin) return;
  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (
      request?.action !== 'approve_extension' ||
      sender.id !== chrome.runtime.id ||
      !sender.tab ||
      sender.frameId !== 0 ||
      !sender.url ||
      new URL(sender.url).origin !== studioOrigin ||
      typeof request.code !== 'string' ||
      !/^[\w-]{32}$/.test(request.code)
    )
      return false;
    void (async () => {
      if (await extensionLinkId()) return 'linked';
      await linkExtension(request.code);
      return 'connected';
    })().then(respond, () => respond('failed'));
    return true;
  });
}
