import { inviteKey } from '@gloss/core/social';
import { extensionPage, studioOrigin } from '../../../../packages/account/src/account.ts';

function site() {
  return extensionPage ? studioOrigin : location.origin;
}

export function inviteLink(token: string) {
  return site() + '/friends#invite=' + token;
}

// Only accept a complete link from this installation. The fragment stays out
// of access logs and is submitted to the API in a signed-in request body.
export function parseInvite(value: string, origin: string) {
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.origin !== origin ||
      url.pathname !== '/friends' ||
      url.search ||
      !url.hash.startsWith('#invite=')
    )
      return '';
    return inviteKey.safeParse(url.hash.slice('#invite='.length)).data ?? '';
  } catch {
    return '';
  }
}

export function invitation(value = location.href) {
  return parseInvite(value, site() ?? '');
}
