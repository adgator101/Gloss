import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { accounts, readAccount } from '../../../packages/account/src/account.ts';
import {
  accessLibrary,
  accountLibrary,
  embedded,
  isNewerRevision,
  type Library,
} from './library.ts';

interface RefreshOptions {
  library?: Library;
  paused: boolean;
  studying: boolean;
  setLibrary: Dispatch<SetStateAction<Library | undefined>>;
  setError: (message: string) => void;
}

export function useLibraryRefresh({
  library,
  paused,
  studying,
  setLibrary,
  setError,
}: RefreshOptions) {
  useEffect(() => {
    if (accounts || !embedded || paused) return;
    let request = 0;
    const refresh = () => {
      const id = ++request;
      void accessLibrary()
        .then((next) => {
          if (id === request) setLibrary(next);
        })
        .catch(() => {
          if (id === request) setError('Could not reload extension words.');
        });
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (
        area === 'local' &&
        (changes.savedWords ||
          changes.glossLearningStats ||
          changes.glossPracticeVault ||
          changes.settings)
      )
        refresh();
    };
    chrome.storage.onChanged.addListener(changed);
    refresh();
    return () => {
      request++;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [paused, setLibrary, setError]);
  useEffect(() => {
    const snapshot = library?.account;
    if (!accounts || !snapshot || paused || studying) return;
    let live = true;
    async function refresh() {
      if (!live || document.visibilityState !== 'visible' || !snapshot) return;
      try {
        const latest = await readAccount();
        if (!live || !isNewerRevision(snapshot, latest)) return;
        const next = accountLibrary(latest);
        // A focus event and the revision listener can finish out of order.
        setLibrary((current) => (isNewerRevision(current?.account, latest) ? next : current));
      } catch {
        if (live) setError('Unable to refresh your wordbook. Reconnect and reload.');
      }
    }
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'session' && 'glossAccountRevision' in changes) refresh();
    };
    window.addEventListener('focus', refresh);
    if (embedded) chrome.storage.onChanged.addListener(changed);
    const timer = setInterval(refresh, 30_000);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      if (embedded) chrome.storage.onChanged.removeListener(changed);
    };
  }, [library, paused, studying, setLibrary, setError]);
}
