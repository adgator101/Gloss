import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import TooltipUI from './components/TooltipUI';
import {
  findAllVideos,
  findSubtitleWordAtPoint,
  getActiveNativeCue,
  tokenizeCueLine,
} from './services/subtitleService';
import type { NativeCueState } from './services/subtitleService';
import { isLookupCandidate, sanitizeWord, wordService } from './services/wordService';
import { DEFAULT_SETTINGS } from './types/wordType';
import type {
  DictionaryResponse,
  ExtensionMessage,
  ExtensionSettings,
  FetchWordResponse,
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

interface HoveredWordRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function rectToPageAnchor(rect: DOMRect): PageAnchor {
  return {
    pageX: rect.left + rect.width / 2 + window.scrollX,
    pageY: rect.top + window.scrollY,
    pageBottom: rect.bottom + window.scrollY,
  };
}

function getSelectionAnchor(): { text: string; anchor: PageAnchor | null } {
  const selection = window.getSelection();
  const rawText = selection?.toString() ?? '';
  const text = rawText.trim();

  if (!selection || selection.rangeCount === 0) {
    return { text, anchor: null };
  }

  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return { text, anchor: null };
  }

  return { text, anchor: rectToPageAnchor(rect) };
}

function anchorToViewport(anchor: PageAnchor | null): SelectionCoords | null {
  if (!anchor) return null;
  return {
    x: anchor.pageX - window.scrollX,
    y: anchor.pageY - window.scrollY,
    bottom: anchor.pageBottom - window.scrollY,
  };
}

function FloatingToolTip() {
  const [isPopupVisible, setIsPopupVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [wordData, setWordData] = useState<DictionaryResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectionCoords, setSelectionCoords] = useState<SelectionCoords | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [hoveredWordRect, setHoveredWordRect] = useState<HoveredWordRect | null>(null);
  const [nativeCue, setNativeCue] = useState<NativeCueState | null>(null);

  const isPopupVisibleRef = useRef(isPopupVisible);
  const settingsRef = useRef(settings);
  const currentQueryRef = useRef<string>('');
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

  // Load initial settings and react live when toggled in the popup.
  useEffect(() => {
    if (!chrome.runtime?.id) return;

    wordService
      .getSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS));

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== 'local' || !changes.settings) return;
      const next = changes.settings.newValue as Partial<ExtensionSettings> | undefined;
      setSettings({
        subtitleModeEnabled:
          typeof next?.subtitleModeEnabled === 'boolean'
            ? next.subtitleModeEnabled
            : DEFAULT_SETTINGS.subtitleModeEnabled,
        autoPauseVideo:
          typeof next?.autoPauseVideo === 'boolean'
            ? next.autoPauseVideo
            : DEFAULT_SETTINGS.autoPauseVideo,
      });
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  const resumePausedVideo = useCallback(() => {
    const video = pausedVideoRef.current;
    pausedVideoRef.current = null;
    if (video && video.isConnected && video.paused) {
      video.play().catch(() => {
        // Autoplay policies may block programmatic resume in rare cases.
      });
    }
  }, []);

  const closePopup = useCallback(() => {
    latestRequestIdRef.current += 1;
    setIsPopupVisible(false);
    setIsLoading(false);
    setErrorMessage(null);
    resumePausedVideo();
  }, [resumePausedVideo]);

  const pauseVideoIfNeeded = useCallback((video: HTMLVideoElement | null) => {
    if (!settingsRef.current.autoPauseVideo || !video) return;
    if (!video.paused && !video.ended) {
      pausedVideoRef.current = video;
      video.pause();
    }
  }, []);

  const lookupWord = useCallback((rawText: string, anchor: PageAnchor | null) => {
    const cleaned = sanitizeWord(rawText);
    if (!cleaned) {
      setWordData(null);
      setErrorMessage('Highlight a word on the page first, then use the shortcut or right-click menu.');
      setSelectionCoords(anchorToViewport(anchor));
      setIsLoading(false);
      setIsPopupVisible(true);
      return;
    }

    if (!isLookupCandidate(rawText)) {
      setWordData(null);
      setErrorMessage('Please highlight a single word or a short phrase (up to 4 words).');
      setSelectionCoords(anchorToViewport(anchor));
      setIsLoading(false);
      setIsPopupVisible(true);
      return;
    }

    if (!chrome.runtime?.id) {
      setWordData(null);
      setErrorMessage('Extension was updated. Please refresh this tab and try again.');
      setSelectionCoords(anchorToViewport(anchor));
      setIsLoading(false);
      setIsPopupVisible(true);
      return;
    }

    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;
    currentQueryRef.current = cleaned.toLowerCase();
    pageAnchorRef.current = anchor;

    setSelectionCoords(anchorToViewport(anchor));
    setErrorMessage(null);
    setIsLoading(true);
    setIsPopupVisible(true);

    try {
      chrome.runtime.sendMessage(
        { action: 'fetch_word', text: cleaned, requestId } satisfies ExtensionMessage,
        (response?: FetchWordResponse) => {
          if (requestId !== latestRequestIdRef.current) return;

          if (chrome.runtime.lastError) {
            setWordData(null);
            setErrorMessage('Could not reach Gloss. Please refresh this page.');
            setIsLoading(false);
            return;
          }

          if (!response || !response.ok || !response.data) {
            setWordData(null);
            setErrorMessage(response?.error ?? 'Unable to look up this word right now.');
            setIsLoading(false);
            return;
          }

          setWordData(response.data);
          setErrorMessage(null);
          setIsLoading(false);
        },
      );
    } catch {
      if (requestId !== latestRequestIdRef.current) return;
      setWordData(null);
      setErrorMessage('Extension was updated. Please refresh this tab and try again.');
      setIsLoading(false);
    }
  }, []);

  // Poll/observe active native HTML5 <track> cues when Subtitle Mode is enabled.
  useEffect(() => {
    if (!settings.subtitleModeEnabled) {
      return;
    }

    let disposed = false;
    const boundTracks = new Set<TextTrack>();

    const updateCue = () => {
      if (disposed) return;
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
    }, 600);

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

        // If this came from a multi-frame hotkey broadcast and this frame has no
        // selection, stay silent so another frame (like a Gemini Artifact or embedded
        // player iframe) can claim the shortcut without a bogus top-frame error.
        if (typeof request.triggerId === 'number') {
          if (!text.trim()) {
            return;
          }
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

    chrome.runtime.onMessage.addListener(messageListener);

    const isEventInsideExtension = (e: Event) =>
      e.composedPath().some(
        (node) =>
          node instanceof Element &&
          (node.id === 'word-explainer-tooltip' || node.id === 'word-explainer-native-cue'),
      );

    // Track pointer-down outside tooltip so single click outside dismisses cleanly.
    let pointerDownOutside = false;

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownOutside = isPopupVisibleRef.current && !isEventInsideExtension(e);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!isPopupVisibleRef.current) return;
      if (isEventInsideExtension(e)) return;

      const { text, anchor } = getSelectionAnchor();
      if (!text) return;

      const cleaned = sanitizeWord(text);
      if (!isLookupCandidate(text)) return;
      if (cleaned.toLowerCase() === currentQueryRef.current) return;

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

      // 1) Subtitle Mode: clicking directly on a DOM subtitle word pauses & explains it.
      if (settingsRef.current.subtitleModeEnabled) {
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

      // 2) Single-click outside dismissal (fixes the two-click bug when text is highlighted).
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
      if (isPopupVisibleRef.current && e.key === 'Escape') {
        closePopup();
      }
    };

    let scrollRafId: number | null = null;
    const syncPosition = () => {
      if (!isPopupVisibleRef.current || !pageAnchorRef.current) return;
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        setSelectionCoords(anchorToViewport(pageAnchorRef.current));
      });
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', syncPosition, { passive: true });
    window.addEventListener('resize', syncPosition, { passive: true });

    return () => {
      chrome.runtime.onMessage.removeListener(messageListener);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('click', handleClickCapture, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', syncPosition);
      window.removeEventListener('resize', syncPosition);
      if (moveRafId !== null) {
        window.cancelAnimationFrame(moveRafId);
      }
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
      }
    };
  }, [closePopup, lookupWord, pauseVideoIfNeeded]);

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
        padding: '6px 10px',
        borderRadius: 10,
        background: 'rgba(15, 23, 42, 0.82)',
        backdropFilter: 'blur(4px)',
        pointerEvents: 'auto',
        zIndex: 2147483646,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }
    : undefined;

  return (
    <>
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
            background: 'rgba(59, 130, 246, 0.24)',
            border: '1px solid rgba(96, 165, 250, 0.75)',
            boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
            pointerEvents: 'none',
            zIndex: 2147483645,
          }}
        />
      )}

      {settings.subtitleModeEnabled && nativeCue && nativeBarStyle && (
        <div id="word-explainer-native-cue" style={nativeBarStyle}>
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
                e.currentTarget.style.background = 'rgba(59, 130, 246, 0.55)';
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

      {isPopupVisible && (
        <TooltipUI
          isLoading={isLoading}
          wordData={wordData}
          errorMessage={errorMessage}
          selectionCoords={selectionCoords}
          onClose={closePopup}
        />
      )}
    </>
  );
}

export default FloatingToolTip;
