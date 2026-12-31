const storageLocks = new Map<string, Promise<unknown>>();

export function withStorageLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (
    globalThis.navigator?.locks &&
    ['chrome-extension:', 'moz-extension:'].includes(globalThis.location?.protocol)
  ) {
    return navigator.locks.request('gloss-storage-' + key, fn);
  }
  const prev = storageLocks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  const tail = next.catch(() => undefined);
  storageLocks.set(key, tail);
  void tail.finally(() => {
    if (storageLocks.get(key) === tail) {
      storageLocks.delete(key);
    }
  });
  return next;
}

export function canUseStorage(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id && chrome.storage?.local);
  } catch {
    return false;
  }
}

export function isExtensionContextValid(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}
