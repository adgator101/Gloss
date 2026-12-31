import { UserError, userMessage } from '@gloss/core/errors';
import { accounts, autoConnect } from '../../../packages/account/src/account.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PipFace } from './components/PipFace';
import { SaveNotice } from './components/SaveNotice';
import TooltipUI from './components/TooltipUI';
import { SubtitleOverlay } from './components/SubtitleOverlay';
import { usePageSelection } from './services/usePageSelection';
import { isExtensionContextValid } from './services/extensionRuntime';
import {
  anchorToViewport,
  getSelectionAnchor,
  rectToPageAnchor,
  type LookupOptions,
  type PageAnchor,
  type SelectionCoords,
  type SelectionPillState,
} from './services/pageSelection';
import { findAllVideos } from './services/subtitleService';
import { matchingContext } from './services/selectionContext';
import { claimShortcut, isEditableEvent } from './services/shortcut';
import { stopSpeaking } from './services/ttsService';
import {
  isLookupCandidate,
  normalizeSettings,
  sanitizeWord,
  wordService,
} from './services/wordService';
import { currentCaption, replay, type Caption } from './services/captionService';
import { useTooltipPreferences } from './services/useTooltipPreferences';
import type {
  DictionaryEntry,
  DictionaryResponse,
  DictionarySource,
  ExtensionMessage,
  FetchWordResponse,
} from './types/wordType';
import { describeInterval, type ReviewWordResponse, type SavedReview } from '@gloss/core';
import { MAX_PHRASE_WORDS } from '@gloss/core/dictionary';

interface HistorySnapshot {
  word: string;
  data: DictionaryResponse | null;
  error: string | null;
  contextSentence?: string;
  source?: DictionarySource;
  cached?: boolean;
}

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

interface FloatingToolTipProps {
  onContextInvalidated?: () => void;
}

function playbackTime(): number | undefined {
  const video = findAllVideos().find((v) => v.currentTime > 0 && v.clientWidth > 200);
  return video?.currentTime;
}

const accessLabel = (result?: { locked?: boolean; needsLink?: boolean }) =>
  result?.locked
    ? result.needsLink && !autoConnect
      ? 'Link to save'
      : 'Unlock to save'
    : undefined;

const openGloss = () => void chrome.runtime.sendMessage({ action: 'account_open' }).catch(() => {});

function FloatingToolTip({ onContextInvalidated }: FloatingToolTipProps) {
  const [isPopupVisible, setIsPopupVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [queriedWord, setQueriedWord] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [accessNeeded, setAccessNeeded] = useState<string>();
  const [saving, setSaving] = useState(false);

  const [caption, setCaption] = useState<Caption>();
  const [replaying, setReplaying] = useState(false);
  const endReplay = useRef<(() => void) | undefined>(undefined);
  const [review, setReview] = useState<SavedReview & { id: string }>();
  const [reviewed, setReviewed] = useState<string>();
  const reviewRef = useRef(review);
  const [notice, setNotice] = useState<{ word: string; ok: boolean; locked?: boolean }>();
  // An interrupted save waits here, in this tab only, until Gloss is unlocked.
  const pendingSave = useRef<SaveRequest | undefined>(undefined);
  const mediaTimeRef = useRef<number | undefined>(undefined);
  const [selectionCoords, setSelectionCoords] = useState<SelectionCoords | null>(null);
  const { settings, setSettings, savedWords, updateSavedWords, tokens } =
    useTooltipPreferences(onContextInvalidated);
  const [accountSaved, setAccountSaved] = useState<string>();
  const [lookupUnconfirmed, setLookupUnconfirmed] = useState(false);
  const statusRequest = useRef(0);
  const bookmark = useRef<Bookmark>({});
  const [selectionPill, setSelectionPill] = useState<SelectionPillState | null>(null);
  const [navStack, setNavStack] = useState<HistorySnapshot[]>([]);
  const [isPinned, setIsPinned] = useState(false);
  const [currentContext, setCurrentContext] = useState<string | undefined>(undefined);
  const isPopupVisibleRef = useRef(isPopupVisible);
  const settingsRef = useRef(settings);
  const currentQueryRef = useRef('');
  const currentSnapshotRef = useRef<HistorySnapshot | null>(null);
  const currentEntryRef = useRef<DictionaryEntry | null>(null);
  const currentContextRef = useRef<string | undefined>(undefined);
  const navStackRef = useRef<HistorySnapshot[]>([]);
  const latestRequestIdRef = useRef(0);
  const pageAnchorRef = useRef<PageAnchor | null>(null);
  const pausedVideoRef = useRef<HTMLVideoElement | null>(null);
  const pronounceActionRef = useRef<(() => void) | null>(null);
  const onContextInvalidatedRef = useRef(onContextInvalidated);

  useEffect(() => {
    isPopupVisibleRef.current = isPopupVisible;
  }, [isPopupVisible]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    onContextInvalidatedRef.current = onContextInvalidated;
  }, [onContextInvalidated]);

  useEffect(() => {
    reviewRef.current = review;
  }, [review]);

  const currentEntry = Array.isArray(wordData) && wordData.length > 0 ? wordData[0] : null;
  useEffect(() => {
    currentEntryRef.current = currentEntry;
  }, [currentEntry]);

  const resumePausedVideo = useCallback(() => {
    const video = pausedVideoRef.current;
    pausedVideoRef.current = null;
    if (video && video.isConnected && video.paused) {
      video.play().catch(() => {});
    }
  }, []);

  const startReplay = useCallback((target: Caption) => {
    endReplay.current?.();
    setReplaying(true);
    endReplay.current = replay(target, () => {
      endReplay.current = undefined;
      setReplaying(false);
    });
  }, []);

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

  const closePopup = useCallback(() => {
    resetSave();
    latestRequestIdRef.current += 1;
    endReplay.current?.();
    setCaption(undefined);
    setReview(undefined);
    setReviewed(undefined);
    stopSpeaking();
    if (isExtensionContextValid()) {
      try {
        chrome.runtime
          .sendMessage({ action: 'stop_audio' } satisfies ExtensionMessage)
          .catch(() => {});
      } catch {
        // Ignore invalidated context.
      }
    }
    setIsPopupVisible(false);
    setIsLoading(false);
    setErrorMessage(null);
    setIsPinned(false);
    navStackRef.current = [];
    setNavStack([]);
    currentSnapshotRef.current = null;
    currentContextRef.current = undefined;
    setCurrentContext(undefined);
    resumePausedVideo();
  }, [resumePausedVideo, resetSave]);

  const pauseVideoIfNeeded = useCallback((video: HTMLVideoElement | null) => {
    if (!settingsRef.current.autoPauseVideo || !video) return;
    if (!video.paused && !video.ended) {
      pausedVideoRef.current = video;
      video.pause();
    }
  }, []);

  const lookupWord = useCallback(
    (rawText: string, anchor: PageAnchor | null, options?: LookupOptions) => {
      const cleaned = sanitizeWord(rawText);
      setSelectionPill(null);
      resetSave();
      setWordData(null);
      const requestId = ++latestRequestIdRef.current;
      setReview(undefined);
      setReviewed(undefined);
      if (!options?.pushHistory && !options?.bypassCache) {
        endReplay.current?.();
        setCaption(options?.caption);
        mediaTimeRef.current = options?.caption?.start ?? playbackTime();
      }

      // Update navigation stack outside state updater (React 19 StrictMode safe).
      if (options?.pushHistory && currentSnapshotRef.current) {
        const nextStack = [...navStackRef.current.slice(-8), currentSnapshotRef.current];
        navStackRef.current = nextStack;
        setNavStack(nextStack);
      } else if (!options?.pushHistory && !options?.bypassCache) {
        navStackRef.current = [];
        setNavStack([]);
      }

      const shouldSaveContext = settingsRef.current.saveContextSentence !== false;
      const contextSentence = shouldSaveContext
        ? matchingContext(
            cleaned,
            options?.contextSentence ??
              (options?.pushHistory ? currentContextRef.current : undefined),
          )
        : undefined;
      currentContextRef.current = contextSentence;
      setCurrentContext(contextSentence);

      setQueriedWord(cleaned);
      setIsPopupVisible(true);
      const invalidContext = 'Gloss was updated. Please refresh this tab and try again.';
      function showPrompt(message: string) {
        setErrorMessage(message);
        pageAnchorRef.current = anchor;
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
      }
      if (!cleaned) {
        return showPrompt(
          options?.caption
            ? 'Choose a word above. Choose a second one to look up the whole phrase.'
            : 'Highlight a word on any page and click the Gloss button, or use the shortcut.',
        );
      }
      if (!isLookupCandidate(rawText)) {
        return showPrompt(
          `Select a single word or a short phrase (up to ${MAX_PHRASE_WORDS} words).`,
        );
      }
      if (!isExtensionContextValid()) {
        showPrompt(invalidContext);
        onContextInvalidatedRef.current?.();
        return;
      }

      currentQueryRef.current = cleaned.toLowerCase();
      if (anchor) {
        pageAnchorRef.current = anchor;
        setSelectionCoords(anchorToViewport(anchor));
      } else if (!isPopupVisibleRef.current) {
        pageAnchorRef.current = null;
        setSelectionCoords(null);
      }

      setErrorMessage(null);
      setIsLoading(true);

      const message: ExtensionMessage = {
        action: 'fetch_word',
        preferredAccent: settingsRef.current.preferredAccent,
        text: cleaned,
        requestId,
        bypassCache: options?.bypassCache,
        contextSentence,
        sourceUrl: shouldSaveContext ? window.location.href : undefined,
        sourceTitle: shouldSaveContext ? document.title : undefined,
      };

      function failLookup(error: string) {
        setErrorMessage(error);
        currentSnapshotRef.current = { word: cleaned, data: null, error, contextSentence };
        setIsLoading(false);
      }

      try {
        chrome.runtime.sendMessage(message, (response?: FetchWordResponse) => {
          if (requestId !== latestRequestIdRef.current) return;
          if (chrome.runtime.lastError)
            return failLookup('Could not reach Gloss. Please refresh this tab.');
          if (!response?.ok || !response.data)
            return failLookup(response?.error ?? 'Unable to look up this word right now.');

          setWordData(response.data);
          setLookupUnconfirmed(!!response.lookupUnconfirmed);
          if (accounts && response.saved !== undefined && Array.isArray(response.data)) {
            bookmark.current = { linkId: response.linkId, savedAt: response.savedAt };
            setAccountSaved(response.saved ? response.data[0].word : '');
          }
          setReview(response.review && { ...response.review, id: crypto.randomUUID() });
          setErrorMessage(null);
          currentSnapshotRef.current = {
            word: cleaned,
            data: response.data,
            error: null,
            contextSentence,
            source: response.source,
            cached: response.cached,
          };
          setIsLoading(false);
        });
      } catch {
        if (requestId !== latestRequestIdRef.current) return;
        failLookup(invalidContext);
        onContextInvalidatedRef.current?.();
      }
    },
    [resetSave],
  );

  // StrictMode-safe go back: compute next stack outside state setter.
  const handleGoBack = useCallback(() => {
    const stack = navStackRef.current;
    if (stack.length === 0) return;

    const previous = stack[stack.length - 1];
    const nextStack = stack.slice(0, -1);
    navStackRef.current = nextStack;
    setNavStack(nextStack);

    latestRequestIdRef.current += 1;
    resetSave();
    setReview(undefined);
    setReviewed(undefined);
    setQueriedWord(previous.word);
    currentQueryRef.current = previous.word.toLowerCase();
    setWordData(previous.data);
    setErrorMessage(previous.error);
    currentContextRef.current = previous.contextSentence;
    setCurrentContext(previous.contextSentence);
    currentSnapshotRef.current = previous;
    setIsLoading(false);
  }, [resetSave]);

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
        if (!status?.linkId) {
          setAccessNeeded(accessLabel(status));
          setSaveError(status?.error || 'Check your account and try again.');
          return;
        }
        linkId = status.linkId;
      }
      const result = await chrome.runtime.sendMessage({ ...message, linkId });
      if (id !== statusRequest.current) return;
      setAccessNeeded(message.remove && result?.locked ? 'Unlock to remove' : accessLabel(result));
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

  // Coming back to the tab after unlocking finishes the save once.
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
          // Only an explicit request to link/unlock may leave a save pending.
          // Never replay a destructive operation after changing accounts.
          pendingSave.current = message;
          openGloss();
        } else void sendSave(message);
        return;
      }
      wordService
        .toggleSavedWord(entry, { ...meta, preferredAccent: settingsRef.current.preferredAccent })
        .then(({ list }) => {
          updateSavedWords(list);
        })
        .catch((err: unknown) => {
          const msg = userMessage(err, 'Could not save word. Please try again.');
          setSaveError(msg);
        });
    },
    [sendSave, accessNeeded, saving, updateSavedWords],
  );

  async function rateWord(rating: 'again' | 'good', ms: number) {
    if (!review) return;
    const { word, savedAt, id } = review;
    const result: ReviewWordResponse | undefined = await chrome.runtime.sendMessage({
      action: 'review_word',
      linkId: bookmark.current.linkId,
      word,
      savedAt,
      rating,
      id,
      ms,
    } satisfies ExtensionMessage);
    if (!result || result.error || result.days === undefined)
      throw new UserError(result?.error || 'Could not save this review. Reload this page.');
    // The reader may have looked up something else meanwhile.
    if (reviewRef.current?.id !== id) return;
    setReview(undefined);
    setReviewed(`+${result.xp} XP. Again in ${describeInterval(result.days)}`);
  }

  const handleTogglePin = useCallback(() => {
    setIsPinned((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), notice.ok ? 2600 : 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  usePageSelection({
    visible: isPopupVisible,
    pinned: isPinned,
    settings,
    currentQuery: currentQueryRef,
    anchor: pageAnchorRef,
    setSelectionCoords,
    setSelectionPill,
    lookupWord,
    pauseVideoIfNeeded,
    closePopup,
  });

  useEffect(() => {
    const messageListener = (
      request: ExtensionMessage,
      _sender: chrome.runtime.MessageSender,
      respond: (value: unknown) => void,
    ) => {
      if (request?.action === 'account_changed') {
        closePopup();
        setWordData(null);
        setNotice(undefined);
        setSelectionPill(null);
      } else if (request?.action === 'trigger_explanation') {
        void claimShortcut(request.triggerId).then((accepted) => {
          if (!accepted) return;
          const { text, anchor, contextSentence } = getSelectionAnchor();
          const line =
            !text && settingsRef.current.subtitleModeEnabled ? currentCaption() : undefined;
          if (line) {
            pauseVideoIfNeeded(line.video);
            lookupWord('', rectToPageAnchor(line.rect), {
              contextSentence: line.text,
              caption: line,
            });
          } else lookupWord(text, anchor, { contextSentence });
        });
      } else if (request?.action === 'explain_selection') {
        const { text, anchor, contextSentence } = getSelectionAnchor();
        lookupWord(request.text || text, anchor, { contextSentence });
      } else if (request?.action === 'capture_context') {
        if (settingsRef.current.saveContextSentence === false) return;
        const { text, contextSentence } = getSelectionAnchor();
        respond({
          contextSentence: matchingContext(request.text || text, contextSentence),
          mediaTime: playbackTime(),
        });
      } else if (request?.action === 'save_notice') {
        setNotice({ word: request.word, ok: request.ok, locked: request.locked });
      } else if (request?.action === 'settings_updated' && request.settings) {
        setSettings(normalizeSettings(request.settings));
      }
    };

    if (isExtensionContextValid()) {
      chrome.runtime?.onMessage?.addListener(messageListener);
    }

    return () => {
      try {
        chrome.runtime?.onMessage?.removeListener(messageListener);
      } catch {
        // Ignore invalidated context during teardown.
      }
    };
  }, [closePopup, lookupWord, pauseVideoIfNeeded, setSettings]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted) return;
      if (e.key === 'Escape') {
        setSelectionPill(null);
        if (isPopupVisibleRef.current) {
          closePopup();
        }
        return;
      }

      if (!isPopupVisibleRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableEvent(e)) return;

      if (e.key === 'Backspace' && navStackRef.current.length > 0) {
        e.preventDefault();
        handleGoBack();
      } else if (reviewRef.current) {
        // The word is already saved, and S would remove it.
        return;
      } else if ((e.key === 's' || e.key === 'S') && currentEntryRef.current) {
        e.preventDefault();
        handleToggleSave(
          currentEntryRef.current,
          accounts && accountSaved === currentEntryRef.current.word,
        );
      } else if ((e.key === 'a' || e.key === 'A') && currentEntryRef.current) {
        e.preventDefault();
        pronounceActionRef.current?.();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [closePopup, handleGoBack, handleToggleSave, accountSaved]);

  const displayedWord = currentEntry?.word;
  useEffect(() => {
    // Back navigation and a locked lookup have no confirmed bookmark state.
    if (accounts && accountSaved === undefined && displayedWord && isPopupVisible && !isLoading)
      void refreshSaveStatus(displayedWord);
  }, [displayedWord, accountSaved, isLoading, isPopupVisible, refreshSaveStatus]);
  const isCurrentSaved = accounts
    ? !!displayedWord && accountSaved === displayedWord
    : currentEntry
      ? savedWords.some((item) => item.word.toLowerCase() === currentEntry.word.toLowerCase())
      : false;

  const suggestions = wordData && !Array.isArray(wordData) ? wordData.suggestions : undefined;

  return (
    <>
      {settings.subtitleModeEnabled && (
        <SubtitleOverlay
          {...{ isPopupVisible, lookupWord, pauseVideoIfNeeded, onContextInvalidated }}
        />
      )}
      {selectionPill && !isPopupVisible && (
        <button
          id="gloss-selection-pill"
          type="button"
          aria-label="Explain selected text with Gloss"
          title="Explain with Gloss"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            lookupWord(selectionPill.text, selectionPill.anchor, {
              contextSentence: selectionPill.contextSentence,
            });
          }}
          style={{
            position: 'fixed',
            left: selectionPill.left,
            top: selectionPill.top,
            width: 30,
            height: 30,
            padding: 3,
            borderRadius: 10,
            border: `1px solid ${tokens.border}`,
            background: tokens.surface,
            boxShadow: '0 8px 20px rgba(15, 23, 42, 0.22)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            pointerEvents: 'auto',
            zIndex: 2147483647,
            animation: 'gloss-pill-in 0.14s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <PipFace size={26} />
        </button>
      )}

      {notice && <SaveNotice tokens={tokens} {...notice} onUnlock={openGloss} />}

      {isPopupVisible && (
        <TooltipUI
          tokens={tokens}
          isLoading={isLoading}
          wordData={wordData}
          queriedWord={queriedWord}
          errorMessage={errorMessage}
          lookupUnconfirmed={lookupUnconfirmed}
          saveError={saveError}
          saveLabel={accessNeeded}
          saving={saving}
          selectionCoords={selectionCoords}
          isSaved={isCurrentSaved}
          review={review}
          reviewed={reviewed}
          onRate={rateWord}
          onSkipReview={() => setReview(undefined)}
          caption={caption}
          replaying={replaying}
          onReplay={() => caption && startReplay(caption)}
          onLookupPhrase={(phrase) =>
            lookupWord(phrase, pageAnchorRef.current, {
              contextSentence: caption?.text,
              caption,
            })
          }
          isPinned={isPinned}
          canGoBack={navStack.length > 0}
          preferredAccent={settings.preferredAccent ?? 'any'}
          ttsFallback={settings.ttsFallback !== false}
          fontSize={settings.fontSize ?? 'md'}
          compactMode={Boolean(settings.compactMode)}
          showSynonymsCount={settings.showSynonymsCount}
          contextSentence={currentContext}
          suggestions={suggestions}
          pronounceActionRef={pronounceActionRef}
          onTogglePin={handleTogglePin}
          onGoBack={handleGoBack}
          onLookupWord={(nextWord) =>
            lookupWord(nextWord, pageAnchorRef.current, { pushHistory: true })
          }
          onToggleSave={handleToggleSave}
          onChoose={(entry) => (currentEntryRef.current = entry)}
          onClose={closePopup}
        />
      )}
    </>
  );
}

export default FloatingToolTip;
