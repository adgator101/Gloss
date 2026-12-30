import type { RecapChoice } from './friends/recap.ts';
import type { ComponentProps } from 'react';
import { go, routeHref, type Route } from './route.ts';

export function Link({
  to,
  recap,
  onClick,
  ...props
}: ComponentProps<'a'> & { to: Route; recap?: RecapChoice }) {
  return (
    <a
      {...props}
      href={routeHref(to, undefined, recap)}
      onClick={(event) => {
        onClick?.(event);
        // Leave new tabs and windows to the browser.
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        go(to, { recap });
      }}
    />
  );
}
