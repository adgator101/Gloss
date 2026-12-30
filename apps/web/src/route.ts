import type { RecapChoice } from './friends/recap.ts';
import { embedded } from './library.ts';

// The website uses real addresses. The copy inside the extension is one file
// with no server to answer /wordbook, so there the page name goes after a #.
const known = ['wordbook', 'progress', 'practice', 'focus', 'friends', 'link', 'account'] as const;
export type Route = 'today' | (typeof known)[number];
const changed = 'gloss-navigate';

export const routeName = (value: string): Route =>
  known.find((id) => id === value.replace(/^[#/]+|\/+$/g, '')) ?? 'today';
export function routeHref(to: Route, fragment = embedded, recap?: RecapChoice) {
  if (to === 'friends' && recap) return (fragment ? '#friends?recap=' : '/friends#recap=') + recap;
  return fragment ? '#' + to : to === 'today' ? '/' : '/' + to;
}

export const route = () => routeName(embedded ? location.hash.split('?')[0] : location.pathname);

export function go(
  to: Route,
  { replace = false, recap }: { replace?: boolean; recap?: RecapChoice } = {},
) {
  const href = routeHref(to, embedded, recap);
  if (replace) history.replaceState(null, '', href);
  else {
    if (route() !== to || recap) history.pushState(null, '', href);
    window.dispatchEvent(new Event(changed));
  }
}

export function onNavigate(listen: () => void) {
  const events = [changed, 'popstate', 'hashchange'];
  for (const name of events) window.addEventListener(name, listen);
  return () => {
    for (const name of events) window.removeEventListener(name, listen);
  };
}

// Bookmarks from before the website had real addresses end in /#wordbook.
export function upgradeAddress() {
  if (embedded) return;
  // Pictures are loaded relative to the address, so /wordbook/ would miss them.
  if (location.pathname !== '/') {
    if (location.pathname !== routeHref(route())) go(route(), { replace: true });
    return;
  }
  const old = routeName(location.hash);
  if (old !== 'today' || location.hash === '#today') go(old, { replace: true });
}
