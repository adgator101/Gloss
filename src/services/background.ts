import { isSafeHttpUrl, wordService } from './wordService';
import type { ExtensionMessage, FetchWordResponse, PlayAudioResponse } from '../types/wordType';

const CONTEXT_MENU_ID = 'gloss-explain-selection';

let creatingOffscreenPromise: Promise<void> | null = null;
const pendingTriggers = new Map<number, ReturnType<typeof setTimeout>>();
let triggerCounter = 0;

async function setupOffscreenDocument(path: string): Promise<void> {
  if (!chrome.offscreen) {
    throw new Error('Offscreen audio API is unavailable in this browser version.');
  }

  const offscreenUrl = chrome.runtime.getURL(path);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });

  if (existingContexts.length > 0) {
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

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Explain "%s" with Gloss',
      contexts: ['selection'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab?.id) return;
  safeSendToTab(
    tab.id,
    { action: 'trigger_explanation', text: info.selectionText },
    info.frameId,
  );
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'trigger_popup') return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const tabId = tab.id;
  triggerCounter += 1;
  const triggerId = triggerCounter;

  const timer = setTimeout(() => {
    pendingTriggers.delete(triggerId);
    safeSendToTab(tabId, { action: 'show_empty_hint' }, 0);
  }, 180);
  pendingTriggers.set(triggerId, timer);

  safeSendToTab(tabId, { action: 'trigger_explanation', triggerId });
});

chrome.runtime.onMessage.addListener(
  (
    request: ExtensionMessage,
    _sender,
    sendResponse: (response: FetchWordResponse | PlayAudioResponse) => void,
  ) => {
    if (request?.action === 'claim_trigger') {
      const timer = pendingTriggers.get(request.triggerId);
      if (timer) {
        clearTimeout(timer);
        pendingTriggers.delete(request.triggerId);
      }
      return false;
    }

    if (request?.action === 'open_shortcuts') {
      const isFirefox =
        typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);
      const url = isFirefox ? 'about:addons' : 'chrome://extensions/shortcuts';
      chrome.tabs.create({ url }).catch(() => {});
      return false;
    }

    if (request?.action === 'fetch_word') {
      const { text, requestId } = request;
      wordService
        .fetchWordExplanation(text)
        .then(async (explanation) => {
          await chrome.storage.local.set({ currentSelectionExplanation: explanation });
          if (Array.isArray(explanation) && explanation.length > 0) {
            await wordService.saveSearchToHistory(explanation[0].word || text);
          }
          sendResponse({ ok: true, data: explanation, requestId });
        })
        .catch((error: unknown) => {
          const message =
            error instanceof Error ? error.message : 'Unable to look up this word right now.';
          sendResponse({ ok: false, error: message, requestId });
        });
      return true;
    }

    if (request?.action === 'play_audio') {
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
              sendResponse(
                response ?? { success: false, error: 'No response from audio player.' },
              );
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

    return false;
  },
);
