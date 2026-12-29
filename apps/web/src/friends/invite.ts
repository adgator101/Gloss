import { handlePattern } from '@gloss/core/social';
import { extensionPage, studioOrigin } from '../../../../packages/account/src/account.ts';

export function inviteLink(handle: string) {
  return (extensionPage ? studioOrigin : location.origin) + '/friends#invite=' + handle;
}

export function invitation() {
  const handle = location.hash.slice('#invite='.length);
  return !extensionPage &&
    location.pathname === '/friends' &&
    location.hash.startsWith('#invite=') &&
    handlePattern.test(handle)
    ? handle
    : '';
}
