import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  disposeSubtitleService,
  findAllVideos,
  findSubtitleWordAtPoint,
  focusAdjacentSubtitleToken,
  getActiveNativeCue,
  tokenizeCueLine,
  type NativeCueState,
} from '../services/subtitleService';
import { isEditableEvent } from '../services/shortcut';
import {
  isEventInsideExtension,
  rectToPageAnchor,
  type LookupWord,
} from '../services/pageSelection';
import { watchCaptions } from '../services/captionService';
import { isExtensionContextValid } from '../services/extensionRuntime';

interface HoveredWordRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface SubtitleOverlayProps {
  isPopupVisible: boolean;
  lookupWord: LookupWord;
  pauseVideoIfNeeded: (video: HTMLVideoElement) => void;
  onContextInvalidated?: () => void;
}

export function SubtitleOverlay({
  isPopupVisible,
  lookupWord,
  pauseVideoIfNeeded,
  onContextInvalidated,
}: SubtitleOverlayProps) {
  const [hoveredWordRect, setHoveredWordRect] = useState<HoveredWordRect | null>(null);
  const [captionKey, setCaptionKey] = useState(false);
  const [nativeCue, setNativeCue] = useState<NativeCueState | null>(null);
  const nativeCueRef = useRef<HTMLDivElement | null>(null);

  const invalidate = useEffectEvent(() => onContextInvalidated?.());
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.isTrusted && e.key === 'Alt' && !e.repeat && !isEditableEvent(e) && !e.ctrlKey)
        setCaptionKey(true);
    }
    function release(e?: KeyboardEvent) {
      if (e && e.key !== 'Alt') return;
      setCaptionKey(false);
      clearHover();
    }
    let moveRafId: number | null = null;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const handleMouseMove = (e: MouseEvent) => {
      if (!e.isTrusted) return;

      if (
        !e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        isEventInsideExtension(e) ||
        !findAllVideos().length
      ) {
        clearHover();
        return;
      }
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (moveRafId !== null) return;

      moveRafId = window.requestAnimationFrame(() => {
        moveRafId = null;
        const hit = findSubtitleWordAtPoint(lastMouseX, lastMouseY);
        if (!hit) {
          setHoveredWordRect(null);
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

    function clearHover() {
      if (moveRafId !== null) window.cancelAnimationFrame(moveRafId);
      moveRafId = null;
      setHoveredWordRect(null);
    }
    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('click', clearHover, true);
    const blur = () => release();
    window.addEventListener('keydown', press, true);
    window.addEventListener('keyup', release, true);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('click', clearHover, true);
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('keyup', release, true);
      window.removeEventListener('blur', blur);
      release();
    };
  }, []);
  useEffect(() => {
    if (!captionKey || isPopupVisible) return;
    const update = () => setNativeCue(getActiveNativeCue());
    update();
    const timer = window.setInterval(update, 250);
    return () => {
      window.clearInterval(timer);
      setNativeCue(null);
    };
  }, [captionKey, isPopupVisible]);

  useEffect(() => () => disposeSubtitleService(), []);
  // Time YouTube captions even when Alt is up so replay has a start time.
  useEffect(() => {
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
    const watched = new Map<HTMLVideoElement, () => void>();
    const bindVideos = () => {
      if (!isExtensionContextValid()) {
        invalidate();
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
  }, []);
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

  const visibleNativeCue = captionKey && !isPopupVisible ? nativeCue : null;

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
      {captionKey && hoveredWordRect && (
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
    </>
  );
}
