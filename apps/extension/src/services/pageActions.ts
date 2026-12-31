import { UserError, userMessage } from '@gloss/core/errors';
import { accounts, SignedOut, extensionLinkId } from '../../../../packages/account/src/account.ts';
import { bookmarkStatus, isSafeHttpUrl, wordService } from './wordService.ts';
import type { DictionaryEntry, ExtensionMessage } from '@gloss/core';

type PageAction =
  | { action: 'account_open' }
  | { action: 'account_display' }
  | { action: 'account_status'; entry: Pick<DictionaryEntry, 'word'> }
  | {
      action: 'account_toggle';
      entry: DictionaryEntry;
      linkId: string;
      remove: boolean;
      savedAt?: number;
      contextSentence?: string;
      mediaTime?: number;
    }
  | Extract<ExtensionMessage, { action: 'review_word' }>;

const accountActions = new Set([
  'account_toggle',
  'account_status',
  'account_display',
  'account_open',
]);

async function handle(request: PageAction, sourceUrl: string, sourceTitle?: string) {
  if (request.action === 'account_display') {
    const { glossDisplay } = await chrome.storage.session.get('glossDisplay');
    return { settings: glossDisplay };
  }
  if (request.action === 'account_open') {
    await chrome.tabs.create({ url: chrome.runtime.getURL('studio/index.html') });
    return {};
  }
  const word = request.action === 'review_word' ? request.word : request.entry?.word;
  if (typeof word !== 'string' || !word.trim() || word.length > 200)
    throw new UserError('Invalid word.');
  if (request.action === 'account_status') {
    const linkId = await extensionLinkId();
    try {
      return await bookmarkStatus(word);
    } catch (error) {
      if (error instanceof SignedOut) return { locked: true, needsLink: error.needsLink, linkId };
      throw error;
    }
  }
  const { savedAt, linkId } = request;
  if (accounts && (typeof linkId !== 'string' || !linkId))
    throw new UserError('Look up the word again to confirm your account.');
  if (request.action === 'review_word') {
    const { rating, id, ms } = request;
    if (
      !Number.isSafeInteger(savedAt) ||
      !['again', 'good'].includes(rating) ||
      typeof id !== 'string' ||
      !/^[\da-f-]{36}$/.test(id) ||
      !Number.isFinite(ms)
    )
      throw new UserError('Invalid review.');
    return wordService.reviewSavedWord(word, request.savedAt, rating, id, ms, linkId);
  }
  if (request.remove === true) {
    if (savedAt === undefined || !Number.isSafeInteger(savedAt))
      throw new UserError('Look up the word again before removing it.');
    await wordService.removeSavedWord(word, savedAt, linkId);
    return { saved: false, linkId };
  }
  const result = await wordService.toggleSavedWord(request.entry, {
    sourceUrl,
    sourceTitle,
    contextSentence: request.contextSentence,
    mediaTime: typeof request.mediaTime === 'number' ? request.mediaTime : undefined,
    keep: true,
    linkId,
  });
  return { saved: result.saved, savedAt: result.savedAt, linkId };
}

// Only the packaged content script may request the state of a single word.
// Keys, credentials and the rest of the library stay in the worker.
export function registerPageActions() {
  chrome.runtime.onMessage.addListener((request: PageAction, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url || !isSafeHttpUrl(sender.url))
      return false;
    if (request?.action !== 'review_word' && !(accounts && accountActions.has(request?.action)))
      return false;
    void handle(request, sender.url, sender.tab.title).then(respond, (err) =>
      respond({
        locked: err instanceof SignedOut,
        needsLink: err instanceof SignedOut && err.needsLink,
        error: userMessage(err, 'Could not update this word.'),
      }),
    );
    return true;
  });
}
