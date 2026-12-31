import { monitorClient } from '../../../../packages/account/src/diagnostics.ts';
import { registerApproval } from './approve.ts';
import { UserError, userMessage } from '@gloss/core/errors';
import { ShortcutClaims } from './shortcut.ts';
import { registerPageActions } from './pageActions.ts';
import {
  accounts,
  expire,
  extensionLinkId,
  SignedOut,
} from '../../../../packages/account/src/account.ts';
import {
  clearDictionaryCache,
  fetchWordDetailed,
  getCacheStats,
  getLearningStats,
  isSafeHttpUrl,
  sanitizeWord,
  wordService,
} from './wordService.ts';
import { DEFAULT_SETTINGS, type ExtensionSettings, withVaultLock } from '@gloss/core';
import {
  AUTH_STATE_STORAGE_KEY,
  AUTH_TOKEN_STORAGE_KEY,
  getAuthState,
  signInWithGoogle,
  signOutGoogle,
} from './authService.ts';
import { getSyncState, syncNow, inspectDrive, lockExtensionSync } from './syncService.ts';
import type {
  AuthResponse,
  CacheStatsResponse,
  ExtensionMessage,
  FetchWordResponse,
  GenericActionResponse,
  LearningStats,
  PlayAudioResponse,
  SyncResponse,
} from '../types/wordType.ts';

const CONTEXT_MENU_EXPLAIN_ID = 'gloss-explain-selection';
const CONTEXT_MENU_SAVE_ID = 'gloss-save-selection';
const AUTO_SYNC_DEBOUNCE_MS = 5_000;

let creatingOffscreenPromise: Promise<void> | null = null;
const shortcuts = new ShortcutClaims();
const latestFetchRequestByOrigin = new Map<string, symbol>();
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;

type BackgroundResponse =
  | FetchWordResponse
  | PlayAudioResponse
  | GenericActionResponse
  | AuthResponse
  | SyncResponse
  | Awaited<ReturnType<typeof inspectDrive>>
  | CacheStatsResponse
  | { ok: boolean; stats?: LearningStats; error?: string };

async function hasOffscreenDocument(path: string): Promise<boolean> {
  if (!chrome.offscreen || !chrome.runtime.getContexts) return false;
  const offscreenUrl = chrome.runtime.getURL(path);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });
  return existingContexts.length > 0;
}

async function setupOffscreenDocument(path: string): Promise<void> {
  if (!chrome.offscreen) {
    throw new Error('Offscreen audio API is unavailable in this browser version.');
  }

  if (await hasOffscreenDocument(path)) {
    return;
  }

  if (!creatingOffscreenPromise) {
    creatingOffscreenPromise = chrome.offscreen
      .createDocument({
        url: path,
        reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
        justification: 'Play pronunciation audio without host page CSP restrictions.',
      })
      .finally(() => {
        creatingOffscreenPromise = null;
      });
  }

  await creatingOffscreenPromise;
}

const safeSendToTab = (tabId: number, message: ExtensionMessage, frameId?: number) => {
  const options = typeof frameId === 'number' ? { frameId } : undefined;
  chrome.tabs.sendMessage(tabId, message, options).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Receiving end does not exist')) {
      return;
    }
    console.warn('Gloss could not contact this tab.');
  });
};

function scheduleAutoSync(): void {
  if (accounts) return;
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
  }
  autoSyncTimer = setTimeout(async () => {
    autoSyncTimer = null;
    try {
      const settings = await wordService.getSettings();
      if (!settings.autoSync) return;
      const auth = await getAuthState();
      if (auth.status !== 'signed_in') return;
      await syncNow({ direction: 'both', interactive: false });
    } catch {
      // Auto-sync is best-effort and never interrupts user actions.
    }
  }, AUTO_SYNC_DEBOUNCE_MS);
}

async function notifyReaders(message: ExtensionMessage) {
  for (const tab of await chrome.tabs.query({}))
    if (tab.id !== undefined) safeSendToTab(tab.id, message);
}
chrome.storage.onChanged?.addListener((changes, area) => {
  if (accounts && area === 'session' && changes.glossAccount?.oldValue) {
    expire();
    latestFetchRequestByOrigin.clear();
    void notifyReaders({ action: 'account_changed' });
  }
  if (accounts && area === 'session' && changes.glossDisplay) {
    const settings =
      (changes.glossDisplay.newValue as ExtensionSettings | undefined) ?? DEFAULT_SETTINGS;
    void notifyReaders({ action: 'settings_updated', settings });
  }
  if (area !== 'local') return;
  for (const key of ['savedWords', 'glossLearningStats', 'glossHistoryClearedAt']) {
    const change = changes[key];
    if (change && JSON.stringify(change.oldValue) !== JSON.stringify(change.newValue)) {
      scheduleAutoSync();
      break;
    }
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_EXPLAIN_ID,
      title: 'Explain "%s" with Gloss',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: CONTEXT_MENU_SAVE_ID,
      title: 'Save "%s" to Gloss Wordbook',
      contexts: ['selection'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;

  if (info.menuItemId === CONTEXT_MENU_EXPLAIN_ID) {
    safeSendToTab(
      tab.id,
      { action: 'explain_selection', text: info.selectionText },
      info.frameId ?? 0,
    );
    return;
  }

  if (info.menuItemId === CONTEXT_MENU_SAVE_ID) {
    const raw = info.selectionText?.trim();
    if (!raw) return;
    const tabId = tab.id;
    const options = { frameId: info.frameId ?? 0 };
    // The page knows which sentence was selected and shows the result.
    const notify = (notice: { word: string; ok: boolean; locked?: boolean }) =>
      void chrome.tabs
        .sendMessage(tabId, { action: 'save_notice', ...notice }, options)
        .catch(() => {});
    void (async () => {
      try {
        const linkId = accounts ? await extensionLinkId() : undefined;
        if (accounts && !linkId) throw new SignedOut();
        const context: { contextSentence?: string; mediaTime?: number } | undefined =
          await chrome.tabs
            .sendMessage(tabId, { action: 'capture_context', text: raw }, options)
            .catch(() => undefined);
        const { preferredAccent } = await wordService.getSettings();
        const result = await fetchWordDetailed(raw, undefined, { preferredAccent });
        if (!Array.isArray(result.data) || result.data.length === 0) {
          notify({ word: raw, ok: false });
          return;
        }
        const entry = result.data[0];
        await wordService.recordLookup(
          entry.word || raw,
          {
            sourceUrl: info.pageUrl || tab.url,
            sourceTitle: tab.title,
            contextSentence: context?.contextSentence,
            mediaTime: context?.mediaTime,
            partOfSpeech: entry.meanings?.[0]?.partOfSpeech,
            phonetic: entry.phonetic ?? entry.phonetics?.find((p) => p.text)?.text ?? null,
          },
          { bookmark: entry, linkId },
        );
        scheduleAutoSync();
        notify({ word: entry.word, ok: true });
      } catch (err) {
        notify({ word: raw, ok: false, locked: err instanceof SignedOut });
      }
    })();
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'trigger_popup') return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return;
  safeSendToTab(tab.id, { action: 'trigger_explanation', triggerId: shortcuts.begin(tab.id) });
});

chrome.tabs.onRemoved?.addListener((tabId) => shortcuts.close(tabId));

// Discard legacy Google Drive credentials on upgrade.
void chrome.storage.local
  .remove?.([AUTH_STATE_STORAGE_KEY, AUTH_TOKEN_STORAGE_KEY])
  .catch(() => {});

const popupOnly = new Set([
  'open_popup_tab',
  'settings_updated',
  'sync_push',
  'sync_pull',
  'cache_stats',
  'cache_clear',
  'get_stats',
]);
const accountActions = new Set([
  'auth_get_state',
  'auth_sign_in',
  'auth_sign_out',
  'sync_get_state',
  'sync_now',
]);

export function canSend(action: string, sender: chrome.runtime.MessageSender): boolean {
  if (sender?.id !== chrome.runtime.id) return false;
  if (accounts && (action.startsWith('auth_') || action.startsWith('sync_'))) return false;
  if (!popupOnly.has(action) && !accountActions.has(action) && action !== 'sync_inspect')
    return true;
  if (!sender.url || (sender.frameId !== undefined && sender.frameId !== 0)) return false;
  const url = sender.url.split('#')[0];
  if (url === chrome.runtime.getURL('studio/index.html'))
    return action === 'sync_inspect' || accountActions.has(action);
  return url === chrome.runtime.getURL('index.html') && action !== 'sync_inspect';
}

registerPageActions();
registerApproval();

chrome.runtime.onMessage.addListener(
  (request: ExtensionMessage, sender, sendResponse: (response: BackgroundResponse) => void) => {
    if (!request || typeof request.action !== 'string' || !canSend(request.action, sender))
      return false;

    if (request.action === 'claim_trigger') {
      sendResponse({ ok: shortcuts.claim(sender.tab?.id, request.triggerId) });
      return false;
    }

    if (request.action === 'open_shortcuts') {
      const isFirefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);
      const url = isFirefox ? 'about:addons' : 'chrome://extensions/shortcuts';
      chrome.tabs.create({ url }).catch(() => {});
      return false;
    }

    if (request.action === 'open_popup_tab') {
      void (async () => {
        try {
          if (request.tab) {
            await chrome.storage.local.set({ glossRequestedPopupTab: request.tab });
          }
          if (typeof chrome.action?.openPopup === 'function') {
            await chrome.action.openPopup();
          }
          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error: userMessage(error, 'Unable to open popup.'),
          });
        }
      })();
      return true;
    }

    if (request.action === 'settings_updated') {
      if (request.settings?.autoSync) {
        scheduleAutoSync();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (request.action === 'fetch_word') {
      const { text, sourceUrl, sourceTitle, requestId, bypassCache, preferredAccent } = request;
      const originKey = `${sender.tab?.id ?? 'popup'}:${sender.frameId ?? 0}`;
      // Popup and frame request counters restart when a document is reopened.
      const token = Symbol();
      latestFetchRequestByOrigin.set(originKey, token);
      const isLatestRequest = () => latestFetchRequestByOrigin.get(originKey) === token;

      const originalLink = accounts ? extensionLinkId().catch(() => undefined) : undefined;
      fetchWordDetailed(text, undefined, { bypassCache, preferredAccent })
        .then(async (result) => {
          const explanation = result.data;
          let recorded: Pick<
            FetchWordResponse,
            'review' | 'saved' | 'lookupUnconfirmed' | 'linkId' | 'savedAt'
          > = {};
          if (isLatestRequest()) {
            if (!accounts)
              await chrome.storage.local.set({ currentSelectionExplanation: explanation });
            try {
              if (Array.isArray(explanation) && explanation.length > 0) {
                const primary = explanation[0];
                const displayWord =
                  sanitizeWord(primary.word || text) || sanitizeWord(text) || text;
                const linkId = await originalLink;
                if (accounts && !linkId) throw new SignedOut();
                const status = await wordService.recordLookup(
                  displayWord,
                  {
                    sourceUrl,
                    sourceTitle,
                    partOfSpeech: primary.meanings?.[0]?.partOfSpeech,
                    phonetic:
                      primary.phonetic ??
                      primary.phonetics?.find((p) => p.text?.trim())?.text?.trim() ??
                      null,
                  },
                  { linkId },
                );
                if (sender.tab && isLatestRequest()) recorded = status;
              }
            } catch (error) {
              if (!accounts) throw error;
              // Public definitions remain available when the account is locked.
              if (!(error instanceof SignedOut)) recorded = { lookupUnconfirmed: true };
            }
          }
          sendResponse({
            ok: true,
            data: explanation,
            ...recorded,
            requestId,
            source: result.source,
            cached: result.cached,
          });
        })
        .catch((error: unknown) => {
          const message = userMessage(error, 'Unable to look up this word right now.');
          sendResponse({ ok: false, error: message, requestId });
        })
        .finally(() => {
          if (isLatestRequest()) latestFetchRequestByOrigin.delete(originKey);
        });
      return true;
    }

    if (request.action === 'play_audio') {
      if (typeof request.url !== 'string' || !isSafeHttpUrl(request.url)) {
        sendResponse({ success: false, error: 'Invalid audio URL.' });
        return false;
      }

      if (!chrome.offscreen) {
        sendResponse({ success: false, error: 'offscreen_unavailable' });
        return false;
      }

      setupOffscreenDocument('offscreen.html')
        .then(() => {
          chrome.runtime.sendMessage(
            {
              action: 'play_audio_offscreen',
              url: request.url,
            } satisfies ExtensionMessage,
            (response?: PlayAudioResponse) => {
              if (chrome.runtime.lastError) {
                sendResponse({
                  success: false,
                  error: 'Could not play audio.',
                });
                return;
              }
              sendResponse(response ?? { success: false, error: 'No response from audio player.' });
            },
          );
        })
        .catch((error: unknown) => {
          const message = userMessage(error, 'Failed to initialize audio player.');
          sendResponse({ success: false, error: message });
        });
      return true;
    }

    if (request.action === 'stop_audio') {
      void (async () => {
        try {
          if (await hasOffscreenDocument('offscreen.html')) {
            await chrome.runtime.sendMessage({ action: 'stop_audio_offscreen' });
          }
          sendResponse({ success: true });
        } catch (error) {
          sendResponse({
            success: false,
            error: userMessage(error, 'Failed to stop audio.'),
          });
        }
      })();
      return true;
    }

    if (request.action === 'auth_get_state') {
      getAuthState()
        .then((state) => sendResponse({ ok: true, state }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              user: null,
              error: userMessage(error, 'Failed to read auth state.'),
            },
            error: userMessage(error, 'Failed to read auth state.'),
          }),
        );
      return true;
    }

    if (request.action === 'auth_sign_in') {
      withVaultLock(() =>
        signInWithGoogle({ clientId: request.clientId, interactive: request.interactive ?? true }),
      )
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              user: null,
              error: userMessage(error, 'Sign-in failed.'),
            },
            error: userMessage(error, 'Sign-in failed.'),
          }),
        );
      return true;
    }

    if (request.action === 'auth_sign_out') {
      withVaultLock(async () => {
        try {
          await lockExtensionSync();
        } catch {
          await signOutGoogle();
          throw new UserError(
            'Signed out, but could not remove the local sync key. Lock sync in Gloss or clear local data after backing up.',
          );
        }
        return signOutGoogle();
      })
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              user: null,
              error: userMessage(error, 'Sign-out failed.'),
            },
            error: userMessage(error, 'Sign-out failed.'),
          }),
        );
      return true;
    }

    if (request.action === 'sync_inspect') {
      withVaultLock(inspectDrive)
        .then(sendResponse)
        .catch(() =>
          sendResponse({
            ok: false,
            error: 'Could not read your Drive wordbook. Check your connection and Google sign-in.',
          }),
        );
      return true;
    }

    if (request.action === 'sync_get_state') {
      getSyncState()
        .then((state) => sendResponse({ ok: true, state }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              pendingChanges: 0,
              lastError: userMessage(error, 'Sync failed.'),
            },
            error: userMessage(error, 'Failed to read sync state.'),
          }),
        );
      return true;
    }

    if (request.action === 'sync_now') {
      syncNow({ direction: 'both', interactive: request.force })
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              pendingChanges: 0,
              lastError: userMessage(error, 'Sync failed.'),
            },
            error: userMessage(error, 'Sync failed.'),
          }),
        );
      return true;
    }

    if (request.action === 'sync_push') {
      syncNow({ direction: 'push' })
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              pendingChanges: 0,
              lastError: userMessage(error, 'Sync failed.'),
            },
            error: userMessage(error, 'Push sync failed.'),
          }),
        );
      return true;
    }

    if (request.action === 'sync_pull') {
      syncNow({ direction: 'pull' })
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            state: {
              status: 'error',
              pendingChanges: 0,
              lastError: userMessage(error, 'Sync failed.'),
            },
            error: userMessage(error, 'Pull sync failed.'),
          }),
        );
      return true;
    }

    if (request.action === 'cache_stats') {
      getCacheStats()
        .then((stats) => sendResponse({ ok: true, stats }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: userMessage(error, 'Failed to read cache stats.'),
          }),
        );
      return true;
    }

    if (request.action === 'cache_clear') {
      clearDictionaryCache()
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: userMessage(error, 'Failed to clear cache.'),
          }),
        );
      return true;
    }

    if (request.action === 'get_stats') {
      getLearningStats()
        .then((stats) => sendResponse({ ok: true, stats }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: userMessage(error, 'Failed to read learning stats.'),
          }),
        );
      return true;
    }

    return false;
  },
);

monitorClient('worker');
