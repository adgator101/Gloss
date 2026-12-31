import { useEffect, useEffectEvent, type RefObject } from 'react';
import { isLookupCandidate, sanitizeWord } from '@gloss/core/dictionary';
import { isEditableEvent } from './shortcut.ts';
import { captionFor } from './captionService.ts';
import { findSubtitleWordAtPoint } from './subtitleService.ts';
import type { ExtensionSettings } from '../types/wordType.ts';
import {
  anchorToViewport,
  getSelectionAnchor,
  isEventInsideExtension,
  rectToPageAnchor,
  type LookupWord,
  type PageAnchor,
  type SelectionCoords,
  type SelectionPillState,
} from './pageSelection.ts';

interface PageSelectionOptions {
  visible: boolean;
  pinned: boolean;
  settings: ExtensionSettings;
  currentQuery: RefObject<string>;
  anchor: RefObject<PageAnchor | null>;
  setSelectionCoords: (coords: SelectionCoords | null) => void;
  setSelectionPill: (pill: SelectionPillState | null) => void;
  lookupWord: LookupWord;
  pauseVideoIfNeeded: (video: HTMLVideoElement | null) => void;
  closePopup: () => void;
}

export function usePageSelection(options: PageSelectionOptions) {
  const {
    currentQuery,
    anchor: pageAnchor,
    setSelectionCoords,
    setSelectionPill,
    closePopup,
    pauseVideoIfNeeded,
    lookupWord,
  } = options;
  const canDismiss = useEffectEvent(() => options.visible && !options.pinned);
  const isVisible = useEffectEvent(() => options.visible);
  const settings = useEffectEvent(() => options.settings);
  useEffect(() => {
    let suppressClick = false;
    let resetTimer: number | undefined;
    let pointerDownOutside = false;

    const resetPointerDown = () => {
      pointerDownOutside = false;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      window.clearTimeout(resetTimer);
      suppressClick = false;
      if (e.button !== 0 || isEventInsideExtension(e)) {
        resetPointerDown();
        return;
      }
      pointerDownOutside = canDismiss();
      setSelectionPill(null);
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!e.isTrusted) return;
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

      if (canDismiss()) {
        const cleaned = sanitizeWord(text);
        if (cleaned.toLowerCase() !== currentQuery.current) {
          suppressClick = true;
          lookupWord(text, anchor, { contextSentence });
        }
        return;
      }

      if (settings().showSelectionButton) {
        const pillLeft = Math.max(8, Math.min(window.innerWidth - 40, rect.right + 6));
        const pillTop = Math.max(8, Math.min(window.innerHeight - 40, rect.top - 32));
        setSelectionPill({ text, anchor, left: pillLeft, top: pillTop, contextSentence });
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      const mode = settings().doubleClickMode;
      if (mode === 'off') return;
      if (mode === 'alt' && !e.altKey) return;
      if (isEventInsideExtension(e) || isEditableEvent(e)) return;

      const { text, anchor, contextSentence } = getSelectionAnchor(true);
      if (!text || !isLookupCandidate(text)) return;

      suppressClick = true;
      lookupWord(text, anchor, { contextSentence });
    };

    const handleClickCapture = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      if (isEventInsideExtension(e)) return;

      if (
        e.button === 0 &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        settings().subtitleModeEnabled
      ) {
        const hit = findSubtitleWordAtPoint(e.clientX, e.clientY);
        if (hit && isLookupCandidate(hit.word)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          suppressClick = false;
          pauseVideoIfNeeded(hit.video);
          lookupWord(hit.word, rectToPageAnchor(hit.rect), {
            contextSentence: hit.contextSentence,
            caption: captionFor(hit.video, hit.contextSentence),
          });
          return;
        }
      }

      if (suppressClick) {
        suppressClick = false;
        resetPointerDown();
        return;
      }

      const dismiss = canDismiss() && pointerDownOutside;
      resetPointerDown();
      if (dismiss) closePopup();
    };

    const handlePointerUp = () => {
      // Defer reset one tick so click capture can still read pointerDownOutside reliably.
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(resetPointerDown, 0);
    };

    let scrollRafId: number | null = null;
    const syncPosition = () => {
      setSelectionPill(null);
      if (!isVisible() || !pageAnchor.current) return;
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        setSelectionCoords(anchorToViewport(pageAnchor.current));
      });
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('pointercancel', resetPointerDown, true);
    document.addEventListener('contextmenu', resetPointerDown, true);
    window.addEventListener('blur', resetPointerDown);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('dblclick', handleDoubleClick);
    document.addEventListener('click', handleClickCapture, true);
    window.addEventListener('scroll', syncPosition, { passive: true });
    window.addEventListener('resize', syncPosition, { passive: true });

    return () => {
      window.clearTimeout(resetTimer);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('pointercancel', resetPointerDown, true);
      document.removeEventListener('contextmenu', resetPointerDown, true);
      window.removeEventListener('blur', resetPointerDown);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('dblclick', handleDoubleClick);
      document.removeEventListener('click', handleClickCapture, true);
      window.removeEventListener('scroll', syncPosition);
      window.removeEventListener('resize', syncPosition);
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
    };
  }, [
    currentQuery,
    pageAnchor,
    setSelectionCoords,
    setSelectionPill,
    closePopup,
    pauseVideoIfNeeded,
    lookupWord,
  ]);
}
