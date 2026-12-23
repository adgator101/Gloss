import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GlossLogo } from './components/GlossLogo';
import TooltipUI from './components/TooltipUI';
import {
  findAllVideos,
  findSubtitleWordAtPoint,
  getActiveNativeCue,
  tokenizeCueLine,
} from './services/subtitleService';
import type { NativeCueState } from './services/subtitleService';
import {
  isLookupCandidate,
  normalizeSettings,
  sanitizeWord,
  wordService,
} from './services/wordService';
import { getThemeTokens } from './styles/theme';
import { DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryEntry,
  DictionaryResponse,
  ExtensionMessage,
  ExtensionSettings,
  FetchWordResponse,
  SavedWord,
} from './types/wordType';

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
}

function rectToPageAnchor(rect: DOMRect): PageAnchor {
  return {
    pageX: rect.left + rect.width / 2 + window.scrollX,
    pageY: rect.top + window.scrollY,
    pageBottom: rect.bottom + window.scrollY,
  };
}

function getSelectionAnchor(): { text: string; anchor: PageAnchor | null; rect: DOMRect | null } {
  const selection = window.getSelection();
  const rawText = selection?.toString() ?? '';
  const text = rawText.trim();

  if (!selection || selection.rangeCount === 0) {
    return { text, anchor: null, rect: null };
  }

  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return { text, anchor: null, rect: null };
  }

  return { text, anchor: rectToPageAnchor(rect), rect };
}

function anchorToViewport(anchor: PageAnchor | null): SelectionCoords | null {
  if (!anchor) return null;
  return {
    x: anchor.pageX - window.scrollX,
    y: anchor.pageY - window.scrollY,
    bottom: anchor.pageBottom - window.scrollY,
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (target as HTMLElement).isContentEditable;
}

function FloatingToolTip() {
  const [isPopupVisible, setIsPopupVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [queriedWord, setQueriedWord] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectionCoords, setSelectionCoords] = useState<SelectionCoords | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [savedWords, setSavedWords] = useState<SavedWord[]>([]);
  const [selectionPill, setSelectionPill] = useState<SelectionPillState | null>(null);
  const [hoveredWordRect, setHoveredWordRect] = useState<HoveredWordRect | null>(null);
  const [nativeCue, setNativeCue] = useState<NativeCueState | null>(null);
  const [navStack, setNavStack] = useState<HistorySnapshot[]>([]);
  const [prefersDark, setPrefersDark] = useState(() =>
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  const isPopupVisibleRef = useRef(isPopupVisible);
  const settingsRef = useRef(settings);
  const currentQueryRef = useRef('');
  const currentSnapshotRef = useRef<HistorySnapshot | null>(null);
  const latestRequestIdRef = useRef(0);
  const pageAnchorRef = useRef<PageAnchor | null>(null);
  const pausedVideoRef = useRef<HTMLVideoElement | null>(null);
  const suppressNextClickCloseRef = useRef(false);

  useEffect(() => {
    isPopupVisibleRef.current = isPopupVisible;
  }, [isPopupVisible]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Listen to OS dark mode changes when theme === 'auto'.
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const handler = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  // Load settings & saved words and stay synced with the popup.
  useEffect(() => {
    if (!chrome.runtime?.id) return;

    wordService.getSettings().then(setSettings).catch(() => {});
    wordService.getSavedWords().then(setSavedWords).catch(() => {});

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
      if (changes.savedWords && Array.isArray(changes.savedWords.newValue)) {
        setSavedWords(changes.savedWords.newValue as SavedWord[]);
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

  const closePopup = useCallback(() => {
    latestRequestIdRef.current += 1;
    setIsPopupVisible(false);
    setIsLoading(false);
    setErrorMessage(null);
    setNavStack([]);
    currentSnapshotRef.current = null;
    resumePausedVideo();
  }, [resumePausedVideo]);

  const pauseVideoIfNeeded = useCallback((video: HTMLVideoElement | null) => {
    if (!settingsRef.current.autoPauseVideo || !video) return;
    if (!video.paused && !video.ended) {
      pausedVideoRef.current = video;
      video.pause();
    }
  }, []);

  const lookupWord = useCallback(
    (rawText: string, anchor: PageAnchor | null, options?: { pushHistory?: boolean }) => {
      const cleaned = sanitizeWord(rawText);
      setSelectionPill(null);

      if (options?.pushHistory && currentSnapshotRef.current) {
        setNavStack((prev) => [...prev.slice(-8), currentSnapshotRef.current!]);
      } else if (!options?.pushHistory) {
        setNavStack([]);
      }

      if (!cleaned) {
        setWordData(null);
        setQueriedWord('');
        setErrorMessage('Highlight a word on any page and click the Gloss button, or use the shortcut.');
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        return;
      }

      if (!isLookupCandidate(rawText)) {
        setWordData(null);
        setQueriedWord(cleaned);
        setErrorMessage('Select a single word or a short phrase (up to 4 words).');
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        return;
      }

      if (!chrome.runtime?.id) {
        setWordData(null);
        setQueriedWord(cleaned);
        setErrorMessage('Gloss was updated. Please refresh this tab and try again.');
        setSelectionCoords(anchorToViewport(anchor));
        setIsLoading(false);
        setIsPopupVisible(true);
        return;
      }

      const requestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = requestId;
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

      try {
        chrome.runtime.sendMessage(
          { action: 'fetch_word', text: cleaned, requestId } satisfies ExtensionMessage,
          (response?: FetchWordResponse) => {
            if (requestId !== latestRequestIdRef.current) return;

            if (chrome.runtime.lastError) {
              const msg = 'Could not reach Gloss. Please refresh this tab.';
              setWordData(null);
              setErrorMessage(msg);
              currentSnapshotRef.current = { word: cleaned, data: null, error: msg };
              setIsLoading(false);
              return;
            }

            if (!response || !response.ok || !response.data) {
              const msg = response?.error ?? 'Unable to look up this word right now.';
              setWordData(null);
              setErrorMessage(msg);
              currentSnapshotRef.current = { word: cleaned, data: null, error: msg };
              setIsLoading(false);
              return;
            }

            setWordData(response.data);
            setErrorMessage(null);
            currentSnapshotRef.current = { word: cleaned, data: response.data, error: null };
            setIsLoading(false);
          },
        );
      } catch {
        if (requestId !== latestRequestIdRef.current) return;
        const msg = 'Gloss was updated. Please refresh this tab and try again.';
        setWordData(null);
        setErrorMessage(msg);
        currentSnapshotRef.current = { word: cleaned, data: null, error: msg };
        setIsLoading(false);
      }
    },
    [],
  );

  const handleGoBack = useCallback(() => {
    setNavStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setQueriedWord(previous.word);
      currentQueryRef.current = previous.word.toLowerCase();
      setWordData(previous.data);
      setErrorMessage(previous.error);
      currentSnapshotRef.current = previous;
      setIsLoading(false);
      return prev.slice(0, -1);
    });
  }, []);

  const handleToggleSave = useCallback((entry: DictionaryEntry) => {
    wordService
      .toggleSavedWord(entry)
      .then(({ list }) => setSavedWords(list))
      .catch(() => {});
  }, []);

  // Poll/observe active native HTML5 <track> cues when Subtitle Mode is enabled.
  useEffect(() => {
    if (!settings.subtitleModeEnabled) return;

    let disposed = false;
    const boundTracks = new Set<TextTrack>();

    const updateCue = () => {
      if (disposed) return;
      if (findAllVideos().length === 0) {
        setNativeCue(null);
        return;
      }
      setNativeCue(getActiveNativeCue());
    };

    const bindVideoTracks = () => {
      const videos = findAllVideos();
      for (const video of videos) {
        const tracks = video.textTracks;
        for (let i = 0; i < tracks.length; i += 1) {
          const track = tracks[i];
          if (!boundTracks.has(track)) {
            boundTracks.add(track);
            track.addEventListener('cuechange', updateCue);
          }
        }
      }
    };

    bindVideoTracks();
    updateCue();

    const intervalId = window.setInterval(() => {
      bindVideoTracks();
      updateCue();
    }, 800);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      for (const track of boundTracks) {
        track.removeEventListener('cuechange', updateCue);
      }
      setNativeCue(null);
    };
  }, [settings.subtitleModeEnabled]);

  useEffect(() => {
    const messageListener = (request: ExtensionMessage) => {
      if (request?.action === 'trigger_explanation') {
        const { text: selectedText, anchor } = getSelectionAnchor();
        const text = selectedText || request.text || '';

        if (typeof request.triggerId === 'number') {
          if (!text.trim()) return;
          if (chrome.runtime?.id) {
            chrome.runtime
              .sendMessage({
                action: 'claim_trigger',
                triggerId: request.triggerId,
              } satisfies ExtensionMessage)
              .catch(() => {});
          }
        }

        lookupWord(text, anchor);
      } else if (request?.action === 'show_empty_hint') {
        lookupWord('', null);
      }
    };

    chrome.runtime?.onMessage?.addListener(messageListener);

    const isEventInsideExtension = (e: Event) =>
      e.composedPath().some(
        (node) =>
          node instanceof Element &&
          (node.id === 'gloss-tooltip' ||
            node.id === 'gloss-selection-pill' ||
            node.id === 'gloss-native-cue'),
      );

    let pointerDownOutside = false;

    const handlePointerDown = (e: PointerEvent) => {
      if (isEventInsideExtension(e)) {
        pointerDownOutside = false;
        return;
      }
      pointerDownOutside = isPopupVisibleRef.current;
      setSelectionPill(null);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (isEventInsideExtension(e)) return;
      if (isEditableElement(e.target)) return;

      const { text, anchor, rect } = getSelectionAnchor();
      if (!text || !anchor || !rect) {
        setSelectionPill(null);
        return;
      }

      if (!isLookupCandidate(text)) {
        setSelectionPill(null);
        return;
      }

      // If tooltip is already open and user highlighted a new word, update it directly.
      if (isPopupVisibleRef.current) {
        const cleaned = sanitizeWord(text);
        if (cleaned.toLowerCase() !== currentQueryRef.current) {
          suppressNextClickCloseRef.current = true;
          lookupWord(text, anchor);
        }
        return;
      }

      // Otherwise show the tiny floating Gloss quick-lookup pill right near the selection.
      if (settingsRef.current.showSelectionButton) {
        const pillLeft = Math.max(8, Math.min(window.innerWidth - 40, rect.right + 6));
        const pillTop = Math.max(8, Math.min(window.innerHeight - 40, rect.top - 32));
        setSelectionPill({ text, anchor, left: pillLeft, top: pillTop });
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      const mode = settingsRef.current.doubleClickMode;
      if (mode === 'off') return;
      if (mode === 'alt' && !e.altKey) return;
      if (isEventInsideExtension(e) || isEditableElement(e.target)) return;

      const { text, anchor } = getSelectionAnchor();
      if (!text || !isLookupCandidate(text)) return;

      suppressNextClickCloseRef.current = true;
      lookupWord(text, anchor);
    };

    let moveRafId: number | null = null;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const handleMouseMove = (e: MouseEvent) => {
      if (!settingsRef.current.subtitleModeEnabled) {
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
      if (isEventInsideExtension(e)) return;

      if (settingsRef.current.subtitleModeEnabled && findAllVideos().length > 0) {
        const hit = findSubtitleWordAtPoint(e.clientX, e.clientY);
        if (hit && isLookupCandidate(hit.word)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          suppressNextClickCloseRef.current = false;
          setHoveredWordRect(null);
          pauseVideoIfNeeded(hit.video);
          lookupWord(hit.word, rectToPageAnchor(hit.rect));
          return;
        }
      }

      if (suppressNextClickCloseRef.current) {
        suppressNextClickCloseRef.current = false;
        return;
      }

      if (isPopupVisibleRef.current && pointerDownOutside) {
        pointerDownOutside = false;
        closePopup();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectionPill(null);
        if (isPopupVisibleRef.current) {
          closePopup();
        }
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
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('dblclick', handleDoubleClick);
    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', syncPosition, { passive: true });
    window.addEventListener('resize', syncPosition, { passive: true });

    return () => {
      chrome.runtime?.onMessage?.removeListener(messageListener);
      document.removeEventListener('pointerdown', handlePointerDown, true);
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
  }, [closePopup, lookupWord, pauseVideoIfNeeded]);

  const currentEntry = Array.isArray(wordData) && wordData.length > 0 ? wordData[0] : null;
  const isCurrentSaved = currentEntry
    ? savedWords.some((item) => item.word.toLowerCase() === currentEntry.word.toLowerCase())
    : false;

  const handleNativeWordClick = (
    token: string,
    video: HTMLVideoElement,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    pauseVideoIfNeeded(video);
    lookupWord(token, rectToPageAnchor(rect));
  };

  const nativeBarStyle: CSSProperties | undefined = nativeCue
    ? {
        position: 'fixed',
        left: `${nativeCue.videoRect.left + nativeCue.videoRect.width / 2}px`,
        top: `${Math.max(16, nativeCue.videoRect.bottom - Math.min(72, nativeCue.videoRect.height * 0.14))}px`,
        transform: 'translate(-50%, -100%)',
        maxWidth: `${Math.max(200, nativeCue.videoRect.width - 32)}px`,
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
      {settings.subtitleModeEnabled && hoveredWordRect && (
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
      {settings.subtitleModeEnabled && nativeCue && nativeBarStyle && (
        <div id="gloss-native-cue" style={nativeBarStyle}>
          {tokenizeCueLine(nativeCue.text).map((token, index) => (
            <button
              key={`${token}-${index}`}
              type="button"
              onClick={(e) => handleNativeWordClick(token, nativeCue.video, e)}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#f8fafc',
                fontSize: Math.max(14, Math.min(22, Math.round(nativeCue.videoRect.width * 0.022))),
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
            lookupWord(selectionPill.text, selectionPill.anchor);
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
          <GlossLogo size={22} />
        </button>
      )}

      {/* Definition Tooltip */}
      {isPopupVisible && (
        <TooltipUI
          tokens={tokens}
          isLoading={isLoading}
          wordData={wordData}
          queriedWord={queriedWord}
          errorMessage={errorMessage}
          selectionCoords={selectionCoords}
          isSaved={isCurrentSaved}
          canGoBack={navStack.length > 0}
          onGoBack={handleGoBack}
          onLookupWord={(nextWord) => lookupWord(nextWord, pageAnchorRef.current, { pushHistory: true })}
          onToggleSave={handleToggleSave}
          onClose={closePopup}
        />
      )}
    </>
  );
}

export default FloatingToolTip;
