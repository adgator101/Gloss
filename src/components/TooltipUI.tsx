import { useCallback, useState } from 'react';
import type { CSSProperties } from 'react';
import type { SelectionCoords } from '../FloatingToolTip';
import { S } from '../styles/tooltipStyles';
import type { DictionaryResponse, ExtensionMessage, PlayAudioResponse } from '../types/wordType';
import { WordDefinitionCard } from './WordDefinitionCard';

const MAX_TOOLTIP_WIDTH = 360;
const EDGE_PADDING = 12;
const CARET_OFFSET = 14;
const CARET_MIN_EDGE = 22;

interface TooltipUIProps {
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  errorMessage?: string | null;
  selectionCoords: SelectionCoords | null;
  onClose: () => void;
}

const TooltipUI = ({
  isLoading,
  wordData,
  errorMessage,
  selectionCoords,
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
  let caretLeft = `${effectiveWidth / 2}px`;
  let caretTop: string | number = 'auto';
  let caretBottom: string | number = -6;
  let caretTransform = 'translateX(-50%) rotate(45deg)';
  let maxBodyHeight = Math.max(160, Math.floor(viewportHeight * 0.6 - 90));

  if (selectionCoords) {
    showCaret = true;
    let idealLeft = selectionCoords.x - effectiveWidth / 2;
    const maxLeft = viewportWidth - EDGE_PADDING - effectiveWidth;

    if (idealLeft < EDGE_PADDING) {
      idealLeft = EDGE_PADDING;
    } else if (idealLeft > maxLeft) {
      idealLeft = maxLeft;
    }

    left = `${idealLeft}px`;
    const rawCaretLeft = selectionCoords.x - idealLeft;
    const clampedCaretLeft = Math.max(
      CARET_MIN_EDGE,
      Math.min(effectiveWidth - CARET_MIN_EDGE, rawCaretLeft),
    );
    caretLeft = `${clampedCaretLeft}px`;

    const spaceBelow = viewportHeight - selectionCoords.bottom - CARET_OFFSET - EDGE_PADDING;
    const spaceAbove = selectionCoords.y - CARET_OFFSET - EDGE_PADDING;
    const placeBelow = spaceBelow >= 220 || spaceBelow >= spaceAbove;

    if (placeBelow) {
      const clampedTop = Math.max(EDGE_PADDING, selectionCoords.bottom + CARET_OFFSET);
      top = `${clampedTop}px`;
      transform = 'translate(0, 0)';
      caretTop = -6;
      caretBottom = 'auto';
      caretTransform = 'translateX(-50%) rotate(225deg)';
      maxBodyHeight = Math.max(140, Math.min(340, viewportHeight - clampedTop - EDGE_PADDING - 80));
    } else {
      const clampedAnchorY = Math.min(viewportHeight - EDGE_PADDING, selectionCoords.y - CARET_OFFSET);
      top = `${clampedAnchorY}px`;
      transform = 'translate(0, -100%)';
      caretTop = 'auto';
      caretBottom = -6;
      caretTransform = 'translateX(-50%) rotate(45deg)';
      maxBodyHeight = Math.max(140, Math.min(340, clampedAnchorY - EDGE_PADDING - 80));
    }
  }

  const cardStyle: CSSProperties = {
    ...S.card,
    width: effectiveWidth,
    top,
    left,
    transform,
  };

  const caretStyle: CSSProperties = {
    ...S.caret,
    left: caretLeft,
    top: caretTop,
    bottom: caretBottom,
    transform: caretTransform,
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
          setPlayingAudioUrl(null);
          if (chrome.runtime.lastError) {
            setAudioError('Could not play pronunciation audio.');
            return;
          }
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
    <div id="word-explainer-tooltip" role="dialog" aria-label="Word definition" style={cardStyle}>
      {showCaret && <div style={caretStyle} />}
      <div style={S.cardInner}>
        <WordDefinitionCard
          isLoading={isLoading}
          wordData={wordData}
          errorMessage={errorMessage}
          audioError={audioError}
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
