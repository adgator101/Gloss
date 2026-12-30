import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import { Pin, X } from 'lucide-react';
import { PipFace } from './PipFace';
import type { SelectionCoords } from '../FloatingToolTip';
import { isTtsAvailable, speakText, stopSpeaking } from '../services/ttsService';
import { getAudioUrl, playAudioInContext } from '../services/wordService';
import type { ThemeTokens } from '../styles/theme';
import type {
  AccentPreference,
  DictionaryEntry,
  DictionaryResponse,
  ExtensionMessage,
  FontSizeOption,
  PlayAudioResponse,
} from '../types/wordType';
import type { SavedReview } from '@gloss/core';
import type { Caption } from '../services/captionService';
import { CaptionStrip } from './CaptionStrip';
import { RecallCard } from './RecallCard';
import { WordDefinitionCard } from './WordDefinitionCard';

const MAX_TOOLTIP_WIDTH = 372;
const EDGE_PADDING = 12;
const CARET_OFFSET = 13;
const CARET_MIN_EDGE = 24;
const DRAG_BAR_HEIGHT = 40;

interface DragPos {
  left: number;
  top: number;
}

interface TooltipUIProps {
  tokens: ThemeTokens;
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  queriedWord?: string;
  errorMessage?: string | null;
  lookupUnconfirmed?: boolean;
  saveError?: string | null;
  saveLabel?: string;
  saving?: boolean;
  selectionCoords: SelectionCoords | null;
  isSaved?: boolean;
  reviewed?: string;
  review?: SavedReview;
  onRate: (rating: 'again' | 'good', ms: number) => Promise<void>;
  onSkipReview: () => void;
  caption?: Caption;
  replaying: boolean;
  onReplay: () => void;
  onLookupPhrase: (phrase: string) => void;
  isPinned?: boolean;
  canGoBack?: boolean;
  preferredAccent?: AccentPreference;
  ttsFallback?: boolean;
  fontSize?: FontSizeOption;
  compactMode?: boolean;
  showSynonymsCount?: number;
  contextSentence?: string;
  suggestions?: string[];
  pronounceActionRef?: MutableRefObject<(() => void) | null>;
  onTogglePin?: () => void;
  onGoBack?: () => void;
  onLookupWord?: (word: string) => void;
  onToggleSave?: (entry: DictionaryEntry, remove?: boolean) => void;
  onChoose?: (entry: DictionaryEntry) => void;
  onClose: () => void;
}

function clampPosition(left: number, top: number, width: number, height: number): DragPos {
  const maxLeft = Math.max(EDGE_PADDING, window.innerWidth - width - EDGE_PADDING);
  const maxTop = Math.max(EDGE_PADDING, window.innerHeight - height - EDGE_PADDING);
  return {
    left: Math.max(EDGE_PADDING, Math.min(maxLeft, left)),
    top: Math.max(EDGE_PADDING, Math.min(maxTop, top)),
  };
}

function stopBackgroundAudio(): void {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
      chrome.runtime
        .sendMessage({ action: 'stop_audio' } satisfies ExtensionMessage)
        .catch(() => {});
    }
  } catch {
    // Ignore invalidated extension context.
  }
}

const srOnlyStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const TooltipUI = ({
  tokens,
  isLoading,
  wordData,
  queriedWord,
  errorMessage,
  lookupUnconfirmed,
  saveError,
  saveLabel,
  saving,
  selectionCoords,
  isSaved,
  reviewed,
  review,
  onRate,
  onSkipReview,
  caption,
  replaying,
  onReplay,
  onLookupPhrase,
  isPinned = false,
  canGoBack,
  preferredAccent = 'any',
  ttsFallback = true,
  fontSize = 'md',
  compactMode = false,
  showSynonymsCount,
  contextSentence,
  suggestions,
  pronounceActionRef,
  onTogglePin,
  onGoBack,
  onLookupWord,
  onToggleSave,
  onChoose,
  onClose,
}: TooltipUIProps) => {
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const [isSpeakingTts, setIsSpeakingTts] = useState(false);
  const [audioErrorState, setAudioErrorState] = useState<{ word: string; message: string } | null>(
    null,
  );
  const [dragPosState, setDragPosState] = useState<{ pos: DragPos; anchorKey: string } | null>(
    null,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const audioRequestIdRef = useRef(0);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    width: number;
    height: number;
    anchorKey: string;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragPosRef = useRef<DragPos | null>(null);

  const currentEntry = Array.isArray(wordData) && wordData.length > 0 ? wordData[0] : null;
  const activeWord = currentEntry?.word ?? queriedWord ?? '';
  const anchorKey = selectionCoords ? `${selectionCoords.x}:${selectionCoords.y}` : 'center';
  const dragPos =
    dragPosState && (isPinned || dragPosState.anchorKey === anchorKey) ? dragPosState.pos : null;
  const audioError =
    audioErrorState && audioErrorState.word === activeWord ? audioErrorState.message : null;
  const isPlayingAnyAudio = playingAudioUrl !== null || isSpeakingTts;

  const setAudioErrorForWord = useCallback((word: string, message: string | null) => {
    setAudioErrorState(message ? { word, message } : null);
  }, []);

  // Stop active audio/TTS on unmount.
  useEffect(() => {
    return () => {
      audioRequestIdRef.current += 1;
      stopSpeaking();
      stopBackgroundAudio();
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
      }
    };
  }, []);

  // Re-clamp tooltip inside viewport on resize or fullscreen transitions.
  useEffect(() => {
    const syncViewport = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
      setDragPosState((prev) => {
        if (!prev) return prev;
        const rect = wrapperRef.current?.getBoundingClientRect();
        const width =
          rect?.width ??
          Math.min(MAX_TOOLTIP_WIDTH, Math.max(180, window.innerWidth - EDGE_PADDING * 2));
        const height = rect?.height ?? 260;
        return { ...prev, pos: clampPosition(prev.pos.left, prev.pos.top, width, height) };
      });
    };

    window.addEventListener('resize', syncViewport, { passive: true });
    document.addEventListener('fullscreenchange', syncViewport);
    document.addEventListener('webkitfullscreenchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      document.removeEventListener('fullscreenchange', syncViewport);
      document.removeEventListener('webkitfullscreenchange', syncViewport);
    };
  }, []);

  const stopAllAudio = useCallback(() => {
    audioRequestIdRef.current += 1;
    setPlayingAudioUrl(null);
    setIsSpeakingTts(false);
    stopSpeaking();
    stopBackgroundAudio();
  }, []);

  const speakWithTts = useCallback(
    (word: string, requestId?: number) => {
      const target = word.trim();
      if (!target) return;
      if (!isTtsAvailable()) {
        setAudioErrorForWord(activeWord, 'Speech synthesis is unavailable in this browser.');
        return;
      }

      const token = requestId ?? audioRequestIdRef.current + 1;
      audioRequestIdRef.current = token;
      stopBackgroundAudio();
      setPlayingAudioUrl(null);
      setAudioErrorForWord(activeWord, null);
      setIsSpeakingTts(true);

      const started = speakText(target, {
        accent: preferredAccent,
        onEnd: () => {
          if (audioRequestIdRef.current !== token) return;
          setIsSpeakingTts(false);
        },
        onError: () => {
          if (audioRequestIdRef.current !== token) return;
          setIsSpeakingTts(false);
          setAudioErrorForWord(activeWord, 'Could not play pronunciation audio.');
        },
      });

      if (!started && audioRequestIdRef.current === token) {
        setIsSpeakingTts(false);
        setAudioErrorForWord(activeWord, 'Could not play pronunciation audio.');
      }
    },
    [activeWord, preferredAccent, setAudioErrorForWord],
  );

  const playAudio = useCallback(
    (url: string) => {
      const token = audioRequestIdRef.current + 1;
      audioRequestIdRef.current = token;
      stopSpeaking();
      setIsSpeakingTts(false);
      setAudioErrorForWord(activeWord, null);
      setPlayingAudioUrl(url);

      const fallbackToTtsOrError = (message: string) => {
        if (audioRequestIdRef.current !== token) return;
        setPlayingAudioUrl(null);
        if (ttsFallback && activeWord && isTtsAvailable()) {
          speakWithTts(activeWord, token);
        } else {
          setAudioErrorForWord(activeWord, message);
        }
      };

      if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
        fallbackToTtsOrError('Extension was updated. Please refresh this page.');
        return;
      }

      try {
        chrome.runtime.sendMessage(
          { action: 'play_audio', url } satisfies ExtensionMessage,
          (response?: PlayAudioResponse) => {
            if (audioRequestIdRef.current !== token) return;

            if (chrome.runtime.lastError) {
              fallbackToTtsOrError('Could not play pronunciation audio.');
              return;
            }
            if (!response?.success && response?.error === 'offscreen_unavailable') {
              playAudioInContext(url).then((fallback) => {
                if (audioRequestIdRef.current !== token) return;
                if (!fallback.success) {
                  fallbackToTtsOrError(fallback.error ?? 'Could not play pronunciation audio.');
                } else {
                  setPlayingAudioUrl(null);
                }
              });
              return;
            }
            if (!response?.success && response?.error !== 'interrupted') {
              fallbackToTtsOrError(response?.error ?? 'Could not play pronunciation audio.');
              return;
            }
            setPlayingAudioUrl(null);
          },
        );
      } catch {
        fallbackToTtsOrError('Could not play pronunciation audio.');
      }
    },
    [activeWord, setAudioErrorForWord, speakWithTts, ttsFallback],
  );

  // Expose pronunciation trigger to FloatingToolTip keyboard shortcut ('a') without extra state/effect cycles.
  useEffect(() => {
    if (!pronounceActionRef) return;
    pronounceActionRef.current = () => {
      if (!currentEntry || isLoading) return;
      const url = getAudioUrl(currentEntry, preferredAccent);
      if (url) {
        playAudio(url);
      } else if (ttsFallback && isTtsAvailable()) {
        speakWithTts(currentEntry.word);
      }
    };
    return () => {
      pronounceActionRef.current = null;
    };
  }, [
    currentEntry,
    isLoading,
    playAudio,
    preferredAccent,
    pronounceActionRef,
    speakWithTts,
    ttsFallback,
  ]);

  const handleClose = useCallback(() => {
    stopAllAudio();
    onClose();
  }, [onClose, stopAllAudio]);

  // Drag-by-header handlers (smooth rAF-throttled + pointer capture).
  const handleDragPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (target?.closest('button')) return;
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;

      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        width: rect.width,
        height: rect.height,
        anchorKey,
      };
      setDragPosState({ pos: { left: rect.left, top: rect.top }, anchorKey });
      setIsDragging(true);
    },
    [anchorKey],
  );

  const handleDragPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const nextLeft = state.originLeft + (e.clientX - state.startX);
    const nextTop = state.originTop + (e.clientY - state.startY);
    pendingDragPosRef.current = clampPosition(nextLeft, nextTop, state.width, state.height);

    if (dragRafRef.current === null) {
      dragRafRef.current = window.requestAnimationFrame(() => {
        dragRafRef.current = null;
        if (pendingDragPosRef.current && dragStateRef.current) {
          setDragPosState({
            pos: pendingDragPosRef.current,
            anchorKey: dragStateRef.current.anchorKey,
          });
        }
      });
    }
  }, []);

  const finishDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const savedAnchorKey = state.anchorKey;
    dragStateRef.current = null;
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    if (pendingDragPosRef.current) {
      setDragPosState({ pos: pendingDragPosRef.current, anchorKey: savedAnchorKey });
      pendingDragPosRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if capture was already released.
    }
    setIsDragging(false);
  }, []);

  const viewportWidth = viewportSize.width;
  const viewportHeight = viewportSize.height;
  const effectiveWidth = Math.min(
    compactMode ? 336 : MAX_TOOLTIP_WIDTH,
    Math.max(180, viewportWidth - EDGE_PADDING * 2),
  );

  let left = `${Math.max(EDGE_PADDING, (viewportWidth - effectiveWidth) / 2)}px`;
  let top = '50%';
  let transform = 'translate(0, -50%)';
  let showCaret = false;
  let caretLeft = effectiveWidth / 2;
  let placeBelow = true;
  let maxBodyHeight = Math.max(
    140,
    Math.min(compactMode ? 300 : 360, viewportHeight - 130 - DRAG_BAR_HEIGHT),
  );

  if (dragPos) {
    showCaret = false;
    left = `${dragPos.left}px`;
    top = `${dragPos.top}px`;
    transform = 'translate(0, 0)';
    maxBodyHeight = Math.max(
      140,
      Math.min(
        compactMode ? 300 : 360,
        viewportHeight - dragPos.top - EDGE_PADDING - 78 - DRAG_BAR_HEIGHT,
      ),
    );
  } else if (selectionCoords) {
    showCaret = true;
    let idealLeft = selectionCoords.x - effectiveWidth / 2;
    const maxLeft = Math.max(EDGE_PADDING, viewportWidth - EDGE_PADDING - effectiveWidth);

    if (idealLeft < EDGE_PADDING) idealLeft = EDGE_PADDING;
    if (idealLeft > maxLeft) idealLeft = maxLeft;

    left = `${idealLeft}px`;
    caretLeft = Math.max(
      CARET_MIN_EDGE,
      Math.min(effectiveWidth - CARET_MIN_EDGE, selectionCoords.x - idealLeft),
    );

    const spaceBelow = viewportHeight - selectionCoords.bottom - CARET_OFFSET - EDGE_PADDING;
    const spaceAbove = selectionCoords.y - CARET_OFFSET - EDGE_PADDING;
    placeBelow = spaceBelow >= 230 || spaceBelow >= spaceAbove;

    if (placeBelow) {
      const clampedTop = Math.max(EDGE_PADDING, selectionCoords.bottom + CARET_OFFSET);
      top = `${clampedTop}px`;
      transform = 'translate(0, 0)';
      maxBodyHeight = Math.max(
        140,
        Math.min(
          compactMode ? 300 : 360,
          viewportHeight - clampedTop - EDGE_PADDING - 78 - DRAG_BAR_HEIGHT,
        ),
      );
    } else {
      const clampedY = Math.min(viewportHeight - EDGE_PADDING, selectionCoords.y - CARET_OFFSET);
      top = `${clampedY}px`;
      transform = 'translate(0, -100%)';
      maxBodyHeight = Math.max(
        140,
        Math.min(compactMode ? 300 : 360, clampedY - EDGE_PADDING - 78 - DRAG_BAR_HEIGHT),
      );
    }
  }

  // Fit the entire card, including multiline errors and the caption controls.
  let available = viewportHeight - EDGE_PADDING * 2;
  if (dragPos) available = viewportHeight - dragPos.top - EDGE_PADDING;
  else if (showCaret) {
    available = (placeBelow ? viewportHeight - parseFloat(top) : parseFloat(top)) - EDGE_PADDING;
    if (available < (caption ? 390 : 300)) {
      showCaret = false;
      top = '50%';
      transform = 'translate(0, -50%)';
      available = viewportHeight - EDGE_PADDING * 2;
      maxBodyHeight = Math.min(compactMode ? 300 : 360, available - 78 - DRAG_BAR_HEIGHT);
    }
  }
  // The caption sits above the card, so the card gives up the same height.
  maxBodyHeight = Math.max(160, maxBodyHeight - (caption ? 96 : 0));

  const baseFontSize = fontSize === 'sm' ? 14 : fontSize === 'lg' ? 17.5 : 15.5;

  const wrapperStyle: CSSProperties = {
    position: 'fixed',
    zIndex: 2147483647,
    width: effectiveWidth,
    top,
    left,
    transform,
    pointerEvents: 'auto',
    filter: tokens.dropShadow,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif',
    fontSize: baseFontSize,
    lineHeight: compactMode ? 1.4 : 1.5,
    color: tokens.text,
    textAlign: 'left',
    boxSizing: 'border-box',
    userSelect: isDragging ? 'none' : undefined,
  };

  const cardStyle: CSSProperties = {
    background: tokens.surface,
    borderRadius: 16,
    border: `1px solid ${isPinned ? tokens.accentBorder : tokens.border}`,
    maxHeight: Math.max(80, available),
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    animation: dragPos ? undefined : 'gloss-pop 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
    transformOrigin:
      selectionCoords && !dragPos
        ? `${caretLeft}px ${placeBelow ? 'top' : 'bottom'}`
        : 'center center',
  };

  const caretStyle: CSSProperties = {
    position: 'absolute',
    left: caretLeft - 8,
    top: placeBelow ? -7 : 'auto',
    bottom: placeBelow ? 'auto' : -7,
    width: 16,
    height: 8,
    pointerEvents: 'none',
    transform: placeBelow ? 'none' : 'rotate(180deg)',
    zIndex: 1,
  };

  const dragBarStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: DRAG_BAR_HEIGHT,
    padding: compactMode ? '0 8px' : '0 6px 0 12px',
    background: tokens.surfaceAlt,
    borderBottom: `1px solid ${tokens.borderSubtle}`,
    cursor: isDragging ? 'grabbing' : 'grab',
    touchAction: 'none',
    userSelect: 'none',
  };

  const pinButtonStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 32,
    height: 32,
    padding: 0,
    borderRadius: 8,
    border: 'none',
    background: isPinned ? tokens.accentSoft : 'transparent',
    color: isPinned ? tokens.accentText : tokens.textMuted,
    fontSize: 10.5,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'inherit',
  };

  // Screen-reader polite status announcement for loading, saved, audio, and error states.
  const liveMessage = isLoading
    ? `Looking up ${queriedWord || 'word'}…`
    : saveError
      ? `Save failed: ${saveError}`
      : errorMessage
        ? errorMessage
        : audioError
          ? audioError
          : isPlayingAnyAudio
            ? `Playing pronunciation for ${activeWord || 'word'}`
            : review && !isLoading
              ? `You saved ${review.word}. What does it mean?`
              : currentEntry
                ? `Definition loaded for ${currentEntry.word}.${isSaved ? ' Saved to Wordbook.' : ''}`
                : '';

  const dialogLabel = activeWord ? `Gloss definition for ${activeWord}` : 'Gloss definition';

  return (
    <div
      ref={wrapperRef}
      id="gloss-tooltip"
      role="dialog"
      aria-modal="false"
      aria-label={dialogLabel}
      style={wrapperStyle}
    >
      <div role="status" aria-live="polite" aria-atomic="true" style={srOnlyStyle}>
        {liveMessage}
      </div>

      {showCaret && (
        <svg viewBox="0 0 16 8" style={caretStyle} aria-hidden="true">
          <path
            d="M0 8 L7.1 0.9 Q8 0 8.9 0.9 L16 8 Z"
            fill={placeBelow ? tokens.surfaceAlt : tokens.surface}
          />
          <path
            d="M0 8 L7.1 0.9 Q8 0 8.9 0.9 L16 8"
            fill="none"
            stroke={isPinned ? tokens.accentBorder : tokens.border}
            strokeWidth="1"
          />
        </svg>
      )}

      <div style={cardStyle}>
        <div
          style={dragBarStyle}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          title="Drag to move"
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 14,
              fontWeight: 700,
              color: tokens.text,
            }}
          >
            <PipFace size={24} />
            <span>Gloss</span>
          </span>

          <span style={{ display: 'inline-flex', gap: 2 }}>
            {onTogglePin && (
              <button
                type="button"
                onClick={onTogglePin}
                aria-pressed={isPinned}
                aria-label="Keep this card open"
                title={isPinned ? 'Close on an outside click' : 'Keep open while reading'}
                style={pinButtonStyle}
              >
                <Pin size={16} fill={isPinned ? 'currentColor' : 'none'} />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close"
              title="Close (Esc)"
              style={{ ...pinButtonStyle, background: 'transparent', color: tokens.textMuted }}
            >
              <X size={18} />
            </button>
          </span>
        </div>

        {caption && (
          <CaptionStrip
            key={caption.text + caption.at}
            tokens={tokens}
            caption={caption}
            word={queriedWord ?? ''}
            replaying={replaying}
            onReplay={onReplay}
            onLookup={onLookupPhrase}
          />
        )}
        {review && !isLoading ? (
          <RecallCard
            key={review.word + review.savedAt}
            tokens={tokens}
            review={review}
            rate={onRate}
            skip={onSkipReview}
          />
        ) : (
          <WordDefinitionCard
            tokens={tokens}
            isLoading={isLoading}
            wordData={wordData}
            queriedWord={queriedWord}
            errorMessage={errorMessage}
            audioError={audioError}
            lookupUnconfirmed={lookupUnconfirmed}
            saveError={saveError}
            saveLabel={saveLabel}
            saving={saving}
            isSaved={isSaved}
            reviewed={reviewed}
            canGoBack={canGoBack}
            onGoBack={onGoBack}
            onLookupWord={onLookupWord}
            onToggleSave={onToggleSave}
            onChoose={onChoose}
            playAudio={playAudio}
            onSpeakTts={ttsFallback ? (word) => speakWithTts(word) : undefined}
            playingAudio={isPlayingAnyAudio}
            maxBodyHeight={maxBodyHeight}
            preferredAccent={preferredAccent}
            fontSize={fontSize}
            synonyms={showSynonymsCount}
            contextSentence={caption ? undefined : contextSentence}
            suggestions={suggestions}
          />
        )}
      </div>
    </div>
  );
};

export default TooltipUI;
