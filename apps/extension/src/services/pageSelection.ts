import { isEditableElement } from './shortcut.ts';
import { selectionContext } from './selectionContext.ts';
import { isCaptionSelection } from './subtitleService.ts';
import type { Caption } from './captionService.ts';

export interface SelectionCoords {
  x: number;
  y: number;
  bottom: number;
}

export interface PageAnchor {
  pageX: number;
  pageY: number;
  pageBottom: number;
}

export interface SelectionPillState {
  text: string;
  anchor: PageAnchor;
  left: number;
  top: number;
  contextSentence?: string;
}

export interface LookupOptions {
  pushHistory?: boolean;
  contextSentence?: string;
  bypassCache?: boolean;
  caption?: Caption;
}

export type LookupWord = (text: string, anchor: PageAnchor | null, options?: LookupOptions) => void;

export function rectToPageAnchor(rect: DOMRect): PageAnchor {
  return {
    pageX: rect.left + rect.width / 2 + window.scrollX,
    pageY: rect.top + window.scrollY,
    pageBottom: rect.bottom + window.scrollY,
  };
}

export function getSelectionAnchor(pageOnly = false): {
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

export function anchorToViewport(anchor: PageAnchor | null): SelectionCoords | null {
  if (!anchor) return null;
  return {
    x: anchor.pageX - window.scrollX,
    y: anchor.pageY - window.scrollY,
    bottom: anchor.pageBottom - window.scrollY,
  };
}

export const isEventInsideExtension = (e: Event) =>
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
