import { useRef, useEffect, useState, useCallback, type RefObject } from 'react';
import { userMessage } from '@gloss/core/errors';
import { accounts, autoConnect } from '../../../../packages/account/src/account.ts';
import { wordService } from './wordService';
import type { DictionaryEntry, ExtensionSettings } from '../types/wordType';

interface Bookmark {
  linkId?: string;
  savedAt?: number;
}

interface SaveRequest extends Bookmark {
  action: 'account_toggle';
  entry: DictionaryEntry;
  remove: boolean;
  mediaTime?: number;
  contextSentence?: string;
}

const accessLabel = (result?: { locked?: boolean; needsLink?: boolean }) =>
  result?.locked
    ? result.needsLink && !autoConnect
      ? 'Link to save'
      : 'Open Gloss to save'
    : undefined;

export function useTooltipSave(
  settingsRef: RefObject<ExtensionSettings>,
  currentContextRef: RefObject<string | undefined>,
  mediaTimeRef: RefObject<number | undefined>,
  updateSavedWords: (list: unknown) => void,
  openGloss: () => void,
) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [accessNeeded, setAccessNeeded] = useState<string>();
  const [saving, setSaving] = useState(false);

  // An interrupted save waits here, in this tab only, until the account is ready.
  const pendingSave = useRef<SaveRequest | undefined>(undefined);
  const [accountSaved, setAccountSaved] = useState<string>();
  const [lookupUnconfirmed, setLookupUnconfirmed] = useState(false);
  const statusRequest = useRef(0);
  const bookmark = useRef<Bookmark>({});
  const resetSave = useCallback(() => {
    statusRequest.current++;
    bookmark.current = {};
    pendingSave.current = undefined;
    setAccessNeeded(undefined);
    setAccountSaved(undefined);
    setLookupUnconfirmed(false);
    setSaving(false);
    setSaveError(null);
  }, []);

  const sendSave = useCallback(async (message: SaveRequest) => {
    const id = ++statusRequest.current;
    setSaving(true);
    setSaveError(null);
    try {
      let { linkId } = message;
      if (!linkId && !message.remove) {
        const status = await chrome.runtime.sendMessage({
          action: 'account_status',
          entry: { word: message.entry.word },
        });
        if (id !== statusRequest.current) return;
        if (!status?.linkId || status.locked) {
          setAccessNeeded(accessLabel(status));
          setSaveError(status?.error || 'Check your account and try again.');
          return;
        }
        linkId = status.linkId;
      }
      const result = await chrome.runtime.sendMessage({ ...message, linkId });
      if (id !== statusRequest.current) return;
      setAccessNeeded(
        message.remove && result?.locked ? 'Open Gloss to remove' : accessLabel(result),
      );
      if (typeof result?.saved !== 'boolean' || result.error) {
        setSaveError(
          result?.error || 'Gloss did not confirm the change. Reload this page and try again.',
        );
        return;
      }
      bookmark.current = { linkId, savedAt: result.savedAt };
      setAccountSaved(result.saved ? message.entry.word : '');
    } catch {
      if (id === statusRequest.current)
        setSaveError('Gloss did not respond. Refresh this page and try again.');
    } finally {
      if (id === statusRequest.current) setSaving(false);
    }
  }, []);

  const refreshSaveStatus = useCallback(async (word: string) => {
    const id = ++statusRequest.current;
    const result = await chrome.runtime
      .sendMessage({ action: 'account_status', entry: { word } })
      .catch(() => undefined);
    if (id !== statusRequest.current) return;
    bookmark.current = { linkId: result?.linkId, savedAt: result?.savedAt };
    setAccountSaved(result?.saved ? word : '');
    setAccessNeeded(accessLabel(result));
  }, []);

  // Coming back to the tab after connecting finishes the save once.
  useEffect(() => {
    if (!accounts) return;
    const retry = () => {
      if (document.visibilityState !== 'visible' || !pendingSave.current) return;
      const message = pendingSave.current;
      pendingSave.current = undefined;
      if (message.remove) {
        // After re-authentication, verify the new account's word status and
        // leave the actual removal to a fresh click.
        void refreshSaveStatus(message.entry.word);
      } else void sendSave(message);
    };
    window.addEventListener('focus', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      window.removeEventListener('focus', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [sendSave, refreshSaveStatus]);

  const handleToggleSave = useCallback(
    (entry: DictionaryEntry, remove = false) => {
      setSaveError(null);
      const shouldSaveContext = settingsRef.current.saveContextSentence !== false;
      const meta = shouldSaveContext
        ? {
            contextSentence: currentContextRef.current,
            sourceUrl: window.location.href,
            sourceTitle: document.title,
            mediaTime: mediaTimeRef.current,
          }
        : undefined;

      if (accounts) {
        if (saving) return;
        const message: SaveRequest = {
          ...bookmark.current,
          action: 'account_toggle',
          remove,
          entry,
          contextSentence: meta?.contextSentence,
          mediaTime: meta?.mediaTime,
        };
        if (accessNeeded) {
          // Only an explicit request to connect may leave a save pending.
          // Never replay a destructive operation after changing accounts.
          pendingSave.current = message;
          openGloss();
        } else void sendSave(message);
        return;
      }
      const id = ++statusRequest.current;
      wordService
        .toggleSavedWord(entry, { ...meta, preferredAccent: settingsRef.current.preferredAccent })
        .then(({ list }) => {
          if (id === statusRequest.current) updateSavedWords(list);
        })
        .catch((err: unknown) => {
          if (id !== statusRequest.current) return;
          const msg = userMessage(err, 'Could not save word. Please try again.');
          setSaveError(msg);
        });
    },
    [
      sendSave,
      accessNeeded,
      saving,
      updateSavedWords,
      settingsRef,
      currentContextRef,
      mediaTimeRef,
      openGloss,
    ],
  );

  return {
    saving,
    saveError,
    accessNeeded,
    accountSaved,
    lookupUnconfirmed,
    setLookupUnconfirmed,
    bookmark,
    setAccountSaved,
    resetSave,
    handleToggleSave,
    refreshSaveStatus,
  };
}
