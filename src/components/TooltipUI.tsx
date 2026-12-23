import { useCallback, useState } from 'react';
import type { CSSProperties } from 'react';
import type { SelectionCoords } from '../FloatingToolTip';
import { playAudioInContext } from '../services/wordService';
import type { ThemeTokens } from '../styles/theme';
import type {
  DictionaryEntry,
  DictionaryResponse,
  ExtensionMessage,
  PlayAudioResponse,
} from '../types/wordType';
import { WordDefinitionCard } from './WordDefinitionCard';

const MAX_TOOLTIP_WIDTH = 372;
const EDGE_PADDING = 12;
const CARET_OFFSET = 13;
const CARET_MIN_EDGE = 24;

interface TooltipUIProps {
  tokens: ThemeTokens;
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  queriedWord?: string;
  errorMessage?: string | null;
  selectionCoords: SelectionCoords | null;
  isSaved?: boolean;
  canGoBack?: boolean;
  onGoBack?: () => void;
  onLookupWord?: (word: string) => void;
  onToggleSave?: (entry: DictionaryEntry) => void;
  onClose: () => void;
}

const TooltipUI = ({
  tokens,
  isLoading,
  wordData,
  queriedWord,
  errorMessage,
  selectionCoords,
  isSaved,
  canGoBack,
  onGoBack,
  onLookupWord,
  onToggleSave,
  onClose,
}: TooltipUIProps) => {
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const effectiveWidth = Math.min(MAX_TOOLTIP_WIDTH, Math.max(180, viewportWidth - EDGE_PADDING * 2));

  let left = `${Math.max(EDGE_PADDING, (viewportWidth - effectiveWidth) / 2)}px`;
  let top = '50%';
  let transform = 'translate(0, -50%)';
  let showCaret = false;
  let caretLeft = effectiveWidth / 2;
  let placeBelow = true;
  let maxBodyHeight = Math.max(160, Math.min(360, viewportHeight - 130));

  if (selectionCoords) {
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
      maxBodyHeight = Math.max(140, Math.min(360, viewportHeight - clampedTop - EDGE_PADDING - 78));
    } else {
      const clampedY = Math.min(viewportHeight - EDGE_PADDING, selectionCoords.y - CARET_OFFSET);
      top = `${clampedY}px`;
      transform = 'translate(0, -100%)';
      maxBodyHeight = Math.max(140, Math.min(360, clampedY - EDGE_PADDING - 78));
    }
  }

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
    fontSize: 14,
    lineHeight: 1.5,
    color: tokens.text,
    textAlign: 'left',
    boxSizing: 'border-box',
  };

  const cardStyle: CSSProperties = {
    background: tokens.surface,
    borderRadius: 16,
    border: `1px solid ${tokens.border}`,
    overflow: 'hidden',
    animation: 'gloss-pop 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
    transformOrigin: selectionCoords
      ? `${caretLeft}px ${placeBelow ? 'top' : 'bottom'}`
      : 'center center',
  };

  // Integrated SVG pointer caret (shares one unified drop-shadow with the card).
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

  const playAudio = useCallback((url: string) => {
    if (!chrome.runtime?.id) {
      setAudioError('Extension was updated. Please refresh this page.');
      return;
    }

    setAudioError(null);
    setPlayingAudioUrl(url);

    try {
      chrome.runtime.sendMessage(
        { action: 'play_audio', url } satisfies ExtensionMessage,
        (response?: PlayAudioResponse) => {
          if (chrome.runtime.lastError) {
            setPlayingAudioUrl(null);
            setAudioError('Could not play pronunciation audio.');
            return;
          }
          if (!response?.success && response?.error === 'offscreen_unavailable') {
            playAudioInContext(url).then((fallback) => {
              setPlayingAudioUrl(null);
              if (!fallback.success) {
                setAudioError(fallback.error ?? 'Could not play pronunciation audio.');
              }
            });
            return;
          }
          setPlayingAudioUrl(null);
          if (!response?.success && response?.error !== 'interrupted') {
            setAudioError(response?.error ?? 'Could not play pronunciation audio.');
          }
        },
      );
    } catch {
      setPlayingAudioUrl(null);
      setAudioError('Could not play pronunciation audio.');
    }
  }, []);

  return (
    <div id="gloss-tooltip" role="dialog" aria-label="Gloss definition" style={wrapperStyle}>
      {showCaret && (
        <svg viewBox="0 0 16 8" style={caretStyle} aria-hidden="true">
          <path d="M0 8 L7.1 0.9 Q8 0 8.9 0.9 L16 8 Z" fill={tokens.surface} />
          <path
            d="M0 8 L7.1 0.9 Q8 0 8.9 0.9 L16 8"
            fill="none"
            stroke={tokens.border}
            strokeWidth="1"
          />
        </svg>
      )}
      <div style={cardStyle}>
        <WordDefinitionCard
          tokens={tokens}
          isLoading={isLoading}
          wordData={wordData}
          queriedWord={queriedWord}
          errorMessage={errorMessage}
          audioError={audioError}
          isSaved={isSaved}
          canGoBack={canGoBack}
          onGoBack={onGoBack}
          onLookupWord={onLookupWord}
          onToggleSave={onToggleSave}
          onClose={onClose}
          playAudio={playAudio}
          playingAudio={playingAudioUrl !== null}
          maxBodyHeight={maxBodyHeight}
        />
      </div>
    </div>
  );
};

export default TooltipUI;
