import type { ExtensionMessage } from './types/wordType';

export async function send<T>(message: ExtensionMessage): Promise<T | undefined> {
  try {
    return (await chrome.runtime.sendMessage(message)) as T;
  } catch {
    // The worker was replaced by an update. The caller shows its own message.
    return undefined;
  }
}

// Only fixed fragments. A saved word never belongs in an address.
export function openGloss(mode?: 'focus' | 'account') {
  void chrome.tabs.create({
    url: chrome.runtime.getURL('studio/index.html' + (mode ? '#' + mode : '')),
  });
}
