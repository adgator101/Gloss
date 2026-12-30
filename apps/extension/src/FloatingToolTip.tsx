import { UserError, userMessage } from '@gloss/core/errors';
import { accounts, autoConnect } from '../../../packages/account/src/account.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { PipFace } from './components/PipFace';
import { SaveNotice } from './components/SaveNotice';
import TooltipUI from './components/TooltipUI';
import {
  disposeSubtitleService,
  findAllVideos,
  findSubtitleWordAtPoint,
  focusAdjacentSubtitleToken,
  getActiveNativeCue,
  isCaptionSelection,
  tokenizeCueLine,
} from './services/subtitleService';
import { matchingContext, selectionContext } from './services/selectionContext';
import type { NativeCueState } from './services/subtitleService';
import { claimShortcut, isEditableElement, isEditableEvent } from './services/shortcut';
import { stopSpeaking } from './services/ttsService';
import {
  isLookupCandidate,
  normalizeSettings,
  sanitizeWord,
  wordService,
} from './services/wordService';
import {
  captionFor,
  currentCaption,
  replay,
  watchCaptions,
  type Caption,
} from './services/captionService';
import { getThemeTokens } from './styles/theme';
import { DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryEntry,
  DictionaryResponse,
  DictionarySource,
  ExtensionMessage,
  ExtensionSettings,
  FetchWordResponse,
  SavedWord,
} from './types/wordType';
import { describeInterval, type ReviewWordResponse, type SavedReview } from '@gloss/core';
import { MAX_PHRASE_WORDS } from '@gloss/core/dictionary';

export interface SelectionCoords {
  x: number;
  y: number;
  bottom: number;
}

interface PageAnchor {
  pageX: number;
  pageY: number;
  pageBottom: number;
}

interface SelectionPillState {
  text: string;
  anchor: PageAnchor;
  left: number;
  top: number;
  contextSentence?: string;
}

interface HoveredWordRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface HistorySnapshot {
  word: string;
  data: DictionaryResponse | null;
  error: string | null;
  contextSentence?: string;
  source?: DictionarySource;
  cached?: boolean;
}

interface LookupOptions {
  pushHistory?: boolean;
  contextSentence?: string;
  bypassCache?: boolean;
  caption?: Caption;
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

function isExtensionContextValid(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function rectToPageAnchor(rect: DOMRect): PageAnchor {
  return {
    pageX: rect.left + rect.width / 2 + window.scrollX,
    pageY: rect.top + window.scrollY,
    pageBottom: rect.bottom + window.scrollY,
  };
}

function getSelectionAnchor(pageOnly = false): {
  text: string;
  anchor: PageAnchor | null;
  rect: DOMRect | null;
  contextSentence?: string;
} {
  const selection = window.getSelection();
  const rawText = selection?.toString() ?? '';
  const text = rawText.trim();

  if (!selection || selection.rangeCount === 0) {
    return { text, anchor: null, rect: null };
  }

  const range = selection.getRangeAt(0);
  if (
    [range.startContainer, range.endContainer].some((node) =>
      isEditableElement(node instanceof Element ? node : node.parentElement),
    )
  )
    return { text: '', anchor: null, rect: null };
  if (pageOnly && text && isCaptionSelection(range)) return { text: '', anchor: null, rect: null };
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return { text, anchor: null, rect: null };
  }

  const contextSentence = text ? selectionContext(range, text) : undefined;
  return { text, anchor: rectToPageAnchor(rect), rect, contextSentence };
}

// Where the main video is, for a link back to this moment.
function playbackTime(): number | undefined {
  const video = findAllVideos().find((v) => v.currentTime > 0 && v.clientWidth > 200);
  return video?.currentTime;
}

function anchorToViewport(anchor: PageAnchor | null): SelectionCoords | null {
  if (!anchor) return null;
  return {
    x: anchor.pageX - window.scrollX,
    y: anchor.pageY - window.scrollY,
    bottom: anchor.pageBottom - window.scrollY,
  };
}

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
  // The due word being asked about, and what the last answer earned.
  const [review, setReview] = useState<SavedReview & { id: string }>();
  const [reviewed, setReviewed] = useState<string>();
  const reviewRef = useRef(review);
  const [notice, setNotice] = useState<{ word: string; ok: boolean; locked?: boolean }>();
  // An interrupted save waits here, in this tab only, until Gloss is unlocked.
  const pendingSave = useRef<SaveRequest | undefined>(undefined);
  const mediaTimeRef = useRef<number | undefined>(undefined);
  const [selectionCoords, setSelectionCoords] = useState<SelectionCoords | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [accountSaved, setAccountSaved] = useState<string>();
  const [lookupUnconfirmed, setLookupUnconfirmed] = useState(false);
  const statusRequest = useRef(0);
  const bookmark = useRef<Bookmark>({});
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const [selectionPill, setSelectionPill] = useState<SelectionPillState | null>(null);
  const [hoveredWordRect, setHoveredWordRect] = useState<HoveredWordRect | null>(null);
  const [captionKey, setCaptionKey] = useState(false);
  const [nativeCue, setNativeCue] = useState<NativeCueState | null>(null);
  const [navStack, setNavStack] = useState<HistorySnapshot[]>([]);
  const [isPinned, setIsPinned] = useState(false);
  const [currentContext, setCurrentContext] = useState<string | undefined>(undefined);
  const [prefersDark, setPrefersDark] = useState(() =>
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  const isPopupVisibleRef = useRef(isPopupVisible);
  const isPinnedRef = useRef(isPinned);
  const settingsRef = useRef(settings);
  const currentQueryRef = useRef('');
  const currentSnapshotRef = useRef<HistorySnapshot | null>(null);
  const currentEntryRef = useRef<DictionaryEntry | null>(null);
  const currentContextRef = useRef<string | undefined>(undefined);
  const navStackRef = useRef<HistorySnapshot[]>([]);
  const latestRequestIdRef = useRef(0);
  const pageAnchorRef = useRef<PageAnchor | null>(null);
  const pausedVideoRef = useRef<HTMLVideoElement | null>(null);
  const suppressNextClickCloseRef = useRef(false);
  const nativeCueRef = useRef<HTMLDivElement | null>(null);
  const pronounceActionRef = useRef<(() => void) | null>(null);
  const onContextInvalidatedRef = useRef(onContextInvalidated);

  useEffect(() => {
    isPopupVisibleRef.current = isPopupVisible;
  }, [isPopupVisible]);

  useEffect(() => {
    isPinnedRef.current = isPinned;
  }, [isPinned]);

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

  // Listen to OS dark mode changes when theme === 'auto'.
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  // Load settings & saved words and stay synced with the popup / sync.
  useEffect(() => {
    if (!isExtensionContextValid()) {
      onContextInvalidatedRef.current?.();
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
      .then((list) => setSavedWords(filterActiveSavedWords(list)))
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
        // Handle deletion/clearing (newValue === undefined) and filter out sync tombstones.
        setSavedWords(filterActiveSavedWords(changes.savedWords.newValue));
      }
    };

    chrome.storage.onChanged?.addListener(handleStorageChange);
    return () => chrome.storage.onChanged?.removeListener(handleStorageChange);
  }, []);

  const tokens = getThemeTokens(
    settings.theme === 'auto' ? (prefersDark ? 'dark' : 'light') : settings.theme,
  );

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

      if (!cleaned) {
        setWordData(null);
        setQueriedWord('');
        setErrorMessage(
          options?.caption
            ? 'Choose a word above. Choose a second one to look up the whole phrase.'
            : 'Highlight a word on any page and click the Gloss button, or use the shortcut.',
        );
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        return;
      }

      if (!isLookupCandidate(rawText)) {
        setWordData(null);
        setQueriedWord(cleaned);
        setErrorMessage(
          `Select a single word or a short phrase (up to ${MAX_PHRASE_WORDS} words).`,
        );
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        return;
      }

      if (!isExtensionContextValid()) {
        setWordData(null);
        setQueriedWord(cleaned);
        setErrorMessage('Gloss was updated. Please refresh this tab and try again.');
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        onContextInvalidatedRef.current?.();
        return;
      }

      currentQueryRef.current = cleaned.toLowerCase();
      setQueriedWord(cleaned);
      if (anchor) {
        pageAnchorRef.current = anchor;
        setSelectionCoords(anchorToViewport(anchor));
      } else if (!isPopupVisibleRef.current) {
        pageAnchorRef.current = null;
        setSelectionCoords(null);
      }

      setErrorMessage(null);
      setIsLoading(true);
      setIsPopupVisible(true);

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

      try {
        chrome.runtime.sendMessage(message, (response?: FetchWordResponse) => {
          if (requestId !== latestRequestIdRef.current) return;

          if (chrome.runtime.lastError) {
            const msg = 'Could not reach Gloss. Please refresh this tab.';
            setWordData(null);
            setErrorMessage(msg);
            currentSnapshotRef.current = {
              word: cleaned,
              data: null,
              error: msg,
              contextSentence,
            };
            setIsLoading(false);
            return;
          }

          if (!response || !response.ok || !response.data) {
            const msg = response?.error ?? 'Unable to look up this word right now.';
            setWordData(null);
            setErrorMessage(msg);
            currentSnapshotRef.current = {
              word: cleaned,
              data: null,
              error: msg,
              contextSentence,
            };
            setIsLoading(false);
            return;
          }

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
        const msg = 'Gloss was updated. Please refresh this tab and try again.';
        setWordData(null);
        setErrorMessage(msg);
        currentSnapshotRef.current = {
          word: cleaned,
          data: null,
          error: msg,
          contextSentence,
        };
        setIsLoading(false);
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
          setSavedWords(filterActiveSavedWords(list));
        })
        .catch((err: unknown) => {
          const msg = userMessage(err, 'Could not save word. Please try again.');
          setSaveError(msg);
        });
    },
    [sendSave, accessNeeded, saving],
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

  // Only draw a second, interactive copy of native captions on explicit request.
  // Keep timing YouTube lines in the background so replay has a start time.
  useEffect(() => {
    if (!settings.subtitleModeEnabled) return;
    function press(e: KeyboardEvent) {
      if (e.isTrusted && e.key === 'Alt' && !e.repeat && !isEditableEvent(e) && !e.ctrlKey)
        setCaptionKey(true);
    }
    function release(e?: KeyboardEvent) {
      if (e && e.key !== 'Alt') return;
      setCaptionKey(false);
      setHoveredWordRect(null);
    }
    const blur = () => release();
    window.addEventListener('keydown', press, true);
    window.addEventListener('keyup', release, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('keyup', release, true);
      window.removeEventListener('blur', blur);
      release();
    };
  }, [settings.subtitleModeEnabled]);

  useEffect(() => {
    if (!captionKey || !settings.subtitleModeEnabled || isPopupVisible) return;
    const update = () => setNativeCue(getActiveNativeCue());
    update();
    const timer = window.setInterval(update, 250);
    return () => {
      window.clearInterval(timer);
      setNativeCue(null);
    };
  }, [captionKey, isPopupVisible, settings.subtitleModeEnabled]);

  useEffect(() => {
    if (!settings.subtitleModeEnabled) {
      disposeSubtitleService();
      return;
    }

    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
    const watched = new Map<HTMLVideoElement, () => void>();
    const bindVideos = () => {
      if (!isExtensionContextValid()) {
        onContextInvalidatedRef.current?.();
        return;
      }
      for (const [video, unwatch] of watched) {
        if (!video.isConnected) {
          unwatch();
          watched.delete(video);
        }
      }
      for (const video of findAllVideos())
        if (!watched.has(video)) watched.set(video, watchCaptions(video));
    };
    bindVideos();
    const intervalId = window.setInterval(bindVideos, 1200);
    return () => {
      window.clearInterval(intervalId);
      for (const unwatch of watched.values()) unwatch();
    };
  }, [settings.subtitleModeEnabled]);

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

    const isEventInsideExtension = (e: Event) =>
      e
        .composedPath()
        .some(
          (node) =>
            node instanceof Element &&
            (node.id === 'gloss-extension-host' ||
              node.id === 'gloss-tooltip' ||
              node.id === 'gloss-selection-pill' ||
              node.id === 'gloss-native-cue'),
        );

    let pointerDownOutside = false;

    const resetPointerDown = () => {
      pointerDownOutside = false;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      if (e.button !== 0) {
        pointerDownOutside = false;
        return;
      }
      if (isEventInsideExtension(e)) {
        pointerDownOutside = false;
        return;
      }
      pointerDownOutside = isPopupVisibleRef.current && !isPinnedRef.current;
      setSelectionPill(null);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      // Ignore right/middle clicks.
      if (e.button !== 0) return;
      if (isEventInsideExtension(e)) return;
      if (isEditableEvent(e)) return;

      const { text, anchor, rect, contextSentence } = getSelectionAnchor(true);
      if (!text || !anchor || !rect) {
        setSelectionPill(null);
        return;
      }

      if (!isLookupCandidate(text)) {
        setSelectionPill(null);
        return;
      }

      // If unpinned tooltip is already open and user highlighted a new word, update it directly.
      if (isPopupVisibleRef.current && !isPinnedRef.current) {
        const cleaned = sanitizeWord(text);
        if (cleaned.toLowerCase() !== currentQueryRef.current) {
          suppressNextClickCloseRef.current = true;
          lookupWord(text, anchor, { contextSentence });
        }
        return;
      }

      // Otherwise show the compact floating Gloss quick-lookup pill near the selection.
      if (settingsRef.current.showSelectionButton) {
        const pillLeft = Math.max(8, Math.min(window.innerWidth - 40, rect.right + 6));
        const pillTop = Math.max(8, Math.min(window.innerHeight - 40, rect.top - 32));
        setSelectionPill({ text, anchor, left: pillLeft, top: pillTop, contextSentence });
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const mode = settingsRef.current.doubleClickMode;
      if (mode === 'off') return;
      if (mode === 'alt' && !e.altKey) return;
      if (isEventInsideExtension(e) || isEditableEvent(e)) return;

      const { text, anchor, contextSentence } = getSelectionAnchor(true);
      if (!text || !isLookupCandidate(text)) return;

      suppressNextClickCloseRef.current = true;
      lookupWord(text, anchor, { contextSentence });
    };

    let moveRafId: number | null = null;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const handleMouseMove = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      if (!e.altKey || e.ctrlKey || e.metaKey || !settingsRef.current.subtitleModeEnabled) {
        setHoveredWordRect((prev) => (prev ? null : prev));
        return;
      }
      if (findAllVideos().length === 0) {
        setHoveredWordRect((prev) => (prev ? null : prev));
        return;
      }
      if (isEventInsideExtension(e)) {
        setHoveredWordRect((prev) => (prev ? null : prev));
        return;
      }

      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (moveRafId !== null) return;

      moveRafId = window.requestAnimationFrame(() => {
        moveRafId = null;
        const hit = findSubtitleWordAtPoint(lastMouseX, lastMouseY);
        if (!hit) {
          setHoveredWordRect((prev) => (prev ? null : prev));
          return;
        }
        setHoveredWordRect({
          left: hit.rect.left - 3,
          top: hit.rect.top - 2,
          width: hit.rect.width + 6,
          height: hit.rect.height + 4,
        });
      });
    };

    const handleClickCapture = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      if (isEventInsideExtension(e)) return;

      if (
        e.button === 0 &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        settingsRef.current.subtitleModeEnabled
      ) {
        const hit = findSubtitleWordAtPoint(e.clientX, e.clientY);
        if (hit && isLookupCandidate(hit.word)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          suppressNextClickCloseRef.current = false;
          setHoveredWordRect(null);
          pauseVideoIfNeeded(hit.video);
          lookupWord(hit.word, rectToPageAnchor(hit.rect), {
            contextSentence: hit.contextSentence,
            caption: captionFor(hit.video, hit.contextSentence),
          });
          return;
        }
      }

      if (suppressNextClickCloseRef.current) {
        suppressNextClickCloseRef.current = false;
        resetPointerDown();
        return;
      }

      if (isPopupVisibleRef.current && !isPinnedRef.current && pointerDownOutside) {
        resetPointerDown();
        closePopup();
      } else {
        resetPointerDown();
      }
    };

    const handlePointerUp = () => {
      // Defer reset one tick so click capture can still read pointerDownOutside reliably.
      window.setTimeout(resetPointerDown, 0);
    };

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

    let scrollRafId: number | null = null;
    const syncPosition = () => {
      setSelectionPill(null);
      if (!isPopupVisibleRef.current || !pageAnchorRef.current) return;
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        setSelectionCoords(anchorToViewport(pageAnchorRef.current));
      });
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('pointercancel', resetPointerDown, true);
    document.addEventListener('contextmenu', resetPointerDown, true);
    window.addEventListener('blur', resetPointerDown);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('dblclick', handleDoubleClick);
    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', syncPosition, { passive: true });
    window.addEventListener('resize', syncPosition, { passive: true });

    return () => {
      try {
        chrome.runtime?.onMessage?.removeListener(messageListener);
      } catch {
        // Ignore invalidated context during teardown.
      }
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('pointercancel', resetPointerDown, true);
      document.removeEventListener('contextmenu', resetPointerDown, true);
      window.removeEventListener('blur', resetPointerDown);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('dblclick', handleDoubleClick);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('click', handleClickCapture, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', syncPosition);
      window.removeEventListener('resize', syncPosition);
      if (moveRafId !== null) window.cancelAnimationFrame(moveRafId);
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
    };
  }, [closePopup, handleGoBack, handleToggleSave, lookupWord, pauseVideoIfNeeded, accountSaved]);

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

  const handleNativeWordClick = (
    token: string,
    cue: NativeCueState,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const { video, text, start, end, contextSentence } = cue;
    const at = video.currentTime;
    pauseVideoIfNeeded(video);
    lookupWord(token, rectToPageAnchor(rect), {
      contextSentence,
      caption: { video, text, start, end, at },
    });
  };

  const handleNativeCueKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      if (focusAdjacentSubtitleToken(nativeCueRef.current, e.currentTarget, 1)) {
        e.preventDefault();
      }
    } else if (e.key === 'ArrowLeft') {
      if (focusAdjacentSubtitleToken(nativeCueRef.current, e.currentTarget, -1)) {
        e.preventDefault();
      }
    }
  };

  const visibleNativeCue =
    captionKey && !isPopupVisible && settings.subtitleModeEnabled ? nativeCue : null;

  const nativeBarStyle: CSSProperties | undefined = visibleNativeCue
    ? {
        position: 'fixed',
        left: `${visibleNativeCue.videoRect.left + visibleNativeCue.videoRect.width / 2}px`,
        top: `${Math.max(16, visibleNativeCue.videoRect.bottom - Math.min(72, visibleNativeCue.videoRect.height * 0.14))}px`,
        transform: 'translate(-50%, -100%)',
        maxWidth: `${Math.max(200, visibleNativeCue.videoRect.width - 32)}px`,
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 4,
        padding: '6px 12px',
        borderRadius: 10,
        background: 'rgba(11, 17, 32, 0.84)',
        backdropFilter: 'blur(6px)',
        pointerEvents: 'auto',
        zIndex: 2147483646,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }
    : undefined;

  return (
    <>
      {/* Subtitle hovered word indicator */}
      {captionKey && settings.subtitleModeEnabled && hoveredWordRect && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: hoveredWordRect.left,
            top: hoveredWordRect.top,
            width: hoveredWordRect.width,
            height: hoveredWordRect.height,
            borderRadius: 6,
            background: 'rgba(59, 130, 246, 0.25)',
            border: '1px solid rgba(96, 165, 250, 0.85)',
            boxShadow: '0 2px 10px rgba(37, 99, 235, 0.28)',
            pointerEvents: 'none',
            zIndex: 2147483645,
          }}
        />
      )}

      {/* Native HTML5 <track> interactive subtitle overlay */}
      {visibleNativeCue && nativeBarStyle && (
        <div
          ref={nativeCueRef}
          id="gloss-native-cue"
          role="group"
          aria-label="Interactive subtitle words"
          style={nativeBarStyle}
        >
          {tokenizeCueLine(visibleNativeCue.text).map((token, index) => (
            <button
              key={`${token}-${index}`}
              type="button"
              aria-label={`Look up ${token}`}
              onClick={(e) => handleNativeWordClick(token, visibleNativeCue, e)}
              onKeyDown={handleNativeCueKeyDown}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#f8fafc',
                fontSize: Math.max(
                  14,
                  Math.min(22, Math.round(visibleNativeCue.videoRect.width * 0.022)),
                ),
                lineHeight: 1.35,
                fontWeight: 500,
                padding: '1px 4px',
                borderRadius: 5,
                cursor: 'pointer',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(59, 130, 246, 0.58)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >
              {token}
            </button>
          ))}
        </div>
      )}

      {/* Floating 1-click Gloss selection pill */}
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

      {/* Definition Tooltip */}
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
