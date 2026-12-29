import { accounts, SignedOut } from '../../../../packages/account/src/account.ts';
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
const CLAIM_TRIGGER_TIMEOUT_MS = 300;
const AUTO_SYNC_DEBOUNCE_MS = 5_000;

let creatingOffscreenPromise: Promise<void> | null = null;
let triggerCounter = 0;

interface PendingTrigger {
  tabId: number;
  timer: ReturnType<typeof setTimeout>;
}

const pendingTriggers = new Map<number, PendingTrigger>();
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
    console.error('Gloss message error:', err);
  });
};

function clearPendingTriggersForTab(tabId: number): void {
  for (const [id, entry] of pendingTriggers.entries()) {
    if (entry.tabId === tabId) {
      clearTimeout(entry.timer);
      pendingTriggers.delete(id);
    }
  }
}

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

// All capture surfaces (including subtitles and the app) write to the same storage.
chrome.storage.onChanged?.addListener((changes, area) => {
  if (accounts && area === 'session' && changes.glossDisplay) {
    const settings =
      (changes.glossDisplay.newValue as ExtensionSettings | undefined) ?? DEFAULT_SETTINGS;
    void chrome.tabs.query({}).then((tabs) => {
      for (const tab of tabs)
        if (tab.id !== undefined) safeSendToTab(tab.id, { action: 'settings_updated', settings });
    });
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
      { action: 'trigger_explanation', text: info.selectionText },
      info.frameId,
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
          entry,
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
  if (!tab?.id) return;

  const tabId = tab.id;
  clearPendingTriggersForTab(tabId);

  triggerCounter += 1;
  const triggerId = triggerCounter;

  const timer = setTimeout(() => {
    const entry = pendingTriggers.get(triggerId);
    if (!entry || entry.tabId !== tabId) return;
    pendingTriggers.delete(triggerId);
    safeSendToTab(tabId, { action: 'show_empty_hint' }, 0);
  }, CLAIM_TRIGGER_TIMEOUT_MS);

  pendingTriggers.set(triggerId, { tabId, timer });

  safeSendToTab(tabId, { action: 'trigger_explanation', triggerId });
});

chrome.tabs.onRemoved?.addListener((tabId) => {
  clearPendingTriggersForTab(tabId);
});

// Remove old persistent credentials on upgrade. Credentials now live only in
// trusted extension session storage, so a browser restart requires sign-in.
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

// Only the packaged content script may ask for a single word's state.
// Never send a session, key or the rest of the library into the page.
if (accounts)
  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url || !isSafeHttpUrl(sender.url))
      return false;
    const sourceUrl = sender.url;
    if (
      !['account_toggle', 'account_status', 'account_display', 'account_open'].includes(
        request?.action,
      )
    )
      return false;
    void (async () => {
      if (request.action === 'account_display') {
        const { glossDisplay } = await chrome.storage.session.get('glossDisplay');
        return { settings: glossDisplay };
      }
      if (request.action === 'account_open') {
        await chrome.tabs.create({ url: chrome.runtime.getURL('studio/index.html') });
        return {};
      }
      const word = request.entry?.word;
      if (typeof word !== 'string' || !word.trim() || word.length > 200)
        throw new Error('Invalid word.');
      if (request.action === 'account_status')
        return {
          saved: (await wordService.getSavedWords()).some(
            (item) => item.word.toLowerCase() === word.toLowerCase(),
          ),
        };
      if (request.remove === true) {
        await wordService.removeSavedWord(word);
        return { saved: false };
      }
      const { saved } = await wordService.toggleSavedWord(request.entry, {
        sourceUrl,
        sourceTitle: sender.tab?.title,
        contextSentence: request.contextSentence,
        mediaTime: typeof request.mediaTime === 'number' ? request.mediaTime : undefined,
        keep: true,
      });
      return { saved };
    })().then(respond, (err) =>
      respond({
        locked: err instanceof SignedOut,
        needsLink: err instanceof SignedOut && err.needsLink,
        error: err instanceof Error && err.message ? err.message : 'Could not save this word.',
      }),
    );
    return true;
  });

// A page may only rate the word it just looked up, never read the wordbook.
chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (
    request?.action !== 'review_word' ||
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    !sender.url ||
    !isSafeHttpUrl(sender.url)
  )
    return false;
  const { word, savedAt, rating, id, ms } = request;
  if (
    typeof word !== 'string' ||
    !word ||
    word.length > 200 ||
    !Number.isSafeInteger(savedAt) ||
    !['again', 'good'].includes(rating) ||
    typeof id !== 'string' ||
    !/^[\da-f-]{36}$/.test(id) ||
    !Number.isFinite(ms)
  ) {
    respond({ error: 'Invalid review.' });
    return false;
  }
  void wordService.reviewSavedWord(word, savedAt, rating, id, ms).then(respond, (err) =>
    respond({
      locked: err instanceof SignedOut,
      error: err instanceof Error && err.message ? err.message : 'Could not save this review.',
    }),
  );
  return true;
});

chrome.runtime.onMessage.addListener(
  (request: ExtensionMessage, sender, sendResponse: (response: BackgroundResponse) => void) => {
    if (!request || typeof request.action !== 'string' || !canSend(request.action, sender))
      return false;

    if (request.action === 'claim_trigger') {
      const entry = pendingTriggers.get(request.triggerId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingTriggers.delete(request.triggerId);
      }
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
            error: error instanceof Error ? error.message : 'Unable to open popup.',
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

      fetchWordDetailed(text, undefined, { bypassCache, preferredAccent })
        .then(async (result) => {
          const explanation = result.data;
          let recorded: Pick<FetchWordResponse, 'review' | 'saved' | 'lookupUnconfirmed'> = {};
          if (isLatestRequest()) {
            if (!accounts)
              await chrome.storage.local.set({ currentSelectionExplanation: explanation });
            try {
              if (Array.isArray(explanation) && explanation.length > 0) {
                const primary = explanation[0];
                const displayWord =
                  sanitizeWord(primary.word || text) || sanitizeWord(text) || text;
                const { saved, review } = await wordService.recordLookup(displayWord, {
                  sourceUrl,
                  sourceTitle,
                  partOfSpeech: primary.meanings?.[0]?.partOfSpeech,
                  phonetic:
                    primary.phonetic ??
                    primary.phonetics?.find((p) => p.text?.trim())?.text?.trim() ??
                    null,
                });
                if (sender.tab) recorded = { saved, review };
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
          const message =
            error instanceof Error ? error.message : 'Unable to look up this word right now.';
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
                  error: chrome.runtime.lastError.message,
                });
                return;
              }
              sendResponse(response ?? { success: false, error: 'No response from audio player.' });
            },
          );
        })
        .catch((error: unknown) => {
          const message =
            error instanceof Error ? error.message : 'Failed to initialize audio player.';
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
            error: error instanceof Error ? error.message : 'Failed to stop audio.',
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
            state: { status: 'error', user: null, error: String(error) },
            error: error instanceof Error ? error.message : 'Failed to read auth state.',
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
              error: error instanceof Error ? error.message : 'Sign-in failed.',
            },
            error: error instanceof Error ? error.message : 'Sign-in failed.',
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
          throw new Error(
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
              error: error instanceof Error ? error.message : 'Sign-out failed.',
            },
            error: error instanceof Error ? error.message : 'Sign-out failed.',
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
            state: { status: 'error', pendingChanges: 0, lastError: String(error) },
            error: error instanceof Error ? error.message : 'Failed to read sync state.',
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
            state: { status: 'error', pendingChanges: 0, lastError: String(error) },
            error: error instanceof Error ? error.message : 'Sync failed.',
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
            state: { status: 'error', pendingChanges: 0, lastError: String(error) },
            error: error instanceof Error ? error.message : 'Push sync failed.',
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
            state: { status: 'error', pendingChanges: 0, lastError: String(error) },
            error: error instanceof Error ? error.message : 'Pull sync failed.',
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
            error: error instanceof Error ? error.message : 'Failed to read cache stats.',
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
            error: error instanceof Error ? error.message : 'Failed to clear cache.',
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
            error: error instanceof Error ? error.message : 'Failed to read learning stats.',
          }),
        );
      return true;
    }

    return false;
  },
);
