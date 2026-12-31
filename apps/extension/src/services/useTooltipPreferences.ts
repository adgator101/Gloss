import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { accounts } from '../../../../packages/account/src/account.ts';
import { getThemeTokens } from '../styles/theme';
import { DEFAULT_SETTINGS, type ExtensionSettings, type SavedWord } from '../types/wordType';
import { isExtensionContextValid } from './extensionRuntime';
import { normalizeSettings, wordService } from './wordService';

function filterActiveSavedWords(raw: unknown): SavedWord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is SavedWord =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as SavedWord).word === 'string' &&
      !(item as SavedWord).deletedAt,
  );
}

export function useTooltipPreferences(onContextInvalidated?: () => void) {
  const invalidate = useEffectEvent(() => onContextInvalidated?.());
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const updateSavedWords = useCallback(
    (list: unknown) => setSavedWords(filterActiveSavedWords(list)),
    [],
  );
  const [prefersDark, setPrefersDark] = useState(() =>
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (!isExtensionContextValid()) {
      invalidate();
      return;
    }

    if (accounts) {
      void chrome.runtime
        .sendMessage({ action: 'account_display' })
        .then((result) => setSettings(normalizeSettings(result?.settings)))
        .catch(() => {});
      return;
    }
    wordService
      .getSettings()
      .then(setSettings)
      .catch(() => {});
    wordService
      .getSavedWords()
      .then(updateSavedWords)
      .catch(() => {});

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'local') return;
      if (changes.settings) {
        setSettings(
          normalizeSettings(changes.settings.newValue as Partial<ExtensionSettings> | undefined),
        );
      }
      if (changes.savedWords) {
        updateSavedWords(changes.savedWords.newValue);
      }
    };

    chrome.storage.onChanged?.addListener(handleStorageChange);
    return () => chrome.storage.onChanged?.removeListener(handleStorageChange);
  }, [updateSavedWords]);

  const tokens = getThemeTokens(
    settings.theme === 'auto' ? (prefersDark ? 'dark' : 'light') : settings.theme,
  );

  return { settings, setSettings, savedWords, updateSavedWords, tokens };
}
