import type { ExtensionMessage } from '@gloss/core';

// Nested frames can all report document.hasFocus(). Only the leaf that owns
// focus may consume a shortcut. Never read a form field to find out what's selected.
function ownsShortcut() {
  if (!document.hasFocus() || document.designMode === 'on') return false;
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active?.matches('iframe, frame, object, embed, #gloss-extension-host')) return false;
  return !isEditableElement(active);
}

export function isEditableElement(target: EventTarget | null) {
  return (
    target instanceof Element &&
    (target.matches('input, textarea, select, [role="textbox"]') ||
      !!(target as HTMLElement).isContentEditable)
  );
}

export function isEditableEvent(event: Event) {
  return event.composedPath().some(isEditableElement);
}

export async function claimShortcut(triggerId: string): Promise<boolean> {
  if (!ownsShortcut()) return false;
  try {
    const result = await chrome.runtime.sendMessage({
      action: 'claim_trigger',
      triggerId,
    } satisfies ExtensionMessage);
    return result?.ok === true && ownsShortcut();
  } catch {
    return false;
  }
}

export class ShortcutClaims {
  private pending = new Map<number, { id: string; expires: number }>();

  begin(tabId: number, now = Date.now()) {
    const id = crypto.randomUUID();
    this.pending.set(tabId, { id, expires: now + 1500 });
    return id;
  }

  claim(tabId: number | undefined, id: string, now = Date.now()) {
    if (tabId === undefined) return false;
    const offer = this.pending.get(tabId);
    if (!offer || offer.id !== id) return false;
    this.pending.delete(tabId);
    return now < offer.expires;
  }

  close(tabId: number) {
    this.pending.delete(tabId);
  }
}
