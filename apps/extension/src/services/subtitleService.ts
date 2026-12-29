/**
 * Performance-first subtitle detection, context capture & word hit-testing.
 * - Lazily discovers open Shadow DOM roots (throttled + MutationObserver-gated)
 *   so pages without videos pay near-zero overhead.
 * - Caches <video> and caption element lookups to keep mousemove fast.
 * - Supports YouTube, Netflix, Prime, Disney+, Hulu, Apple TV+, Video.js, Plyr,
 *   JW Player, Vidstack, Artplayer, DPlayer, Flowplayer, Clappr, MediaElement,
 *   Shaka, Bitmovin, open Shadow DOMs, native HTML5 <track> cues, and a conservative
 *   overlay fallback for custom video players.
 */

const SUBTITLE_SELECTORS = [
  '.ytp-caption-segment',
  '.player-timedtext-text-container',
  '.player-timedtext span',
  '.atvwebplayersdk-captions-text',
  '.dss-subtitle-renderer-line',
  '.dss-subtitle-renderer-cue',
  '.caption-text-box',
  '.subtitle-text',
  'media-captions',
  '.vds-captions',
  '.art-subtitle',
  '.dplayer-subtitle',
  '.fp-captions',
  '.mejs__captions-layer',
  '[data-cl-cc]',
  '.vjs-text-track-cue',
  '.vjs-text-track-display > div > div',
  '.plyr__caption',
  '.jw-text-track-cue',
  '.jw-captions',
  '.shaka-text-container span',
  '.bmpui-ui-subtitle-label',
  '[data-testid*="caption"]',
  '[data-testid*="subtitle"]',
  '[class*="subtitle"]',
  '[class*="caption"]',
  '[class*="timedtext"]',
  '[class*="track-cue"]',
].join(', ');

const SUBTITLE_CUE_CONTAINER_SELECTORS = [
  '.ytp-caption-window-container',
  '.caption-window',
  '.player-timedtext-text-container',
  '.player-timedtext',
  '.atvwebplayersdk-captions-text',
  '.dss-subtitle-renderer-cue',
  '.dss-subtitle-renderer-line',
  '.caption-text-box',
  '.subtitle-text',
  'media-captions',
  '.vds-captions',
  '.art-subtitle',
  '.dplayer-subtitle',
  '.fp-captions',
  '.mejs__captions-layer',
  '.vjs-text-track-cue',
  '.plyr__caption',
  '.jw-text-track-cue',
  '.jw-captions',
  '.shaka-text-container',
  '.bmpui-ui-subtitle-label',
  '[data-testid*="caption"]',
  '[data-testid*="subtitle"]',
].join(', ');

const KNOWN_VIDEO_HOST_SELECTORS = [
  'ytd-player',
  'ytd-watch-flexy',
  'video-js',
  'media-player',
  'media-controller',
  'vds-media',
  'plyr',
  'jw-player',
  'shaka-player',
  'mux-player',
  'brightcove-player',
  'wistia-player',
  'vimeo-player',
  'dash-player',
  'hls-player',
  '[data-player]',
  '[data-testid*="player"]',
  '.html5-video-player',
  '.video-js',
  '.plyr',
  '.jwplayer',
  '.shaka-video-container',
].join(', ');

const IGNORED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'PATH',
  'VIDEO',
  'AUDIO',
  'CANVAS',
  'BUTTON',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'A',
  'NAV',
  'HEADER',
]);

const WORD_REGEX = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const HTML_TAG_REGEX = /<[^>]*>/g;
const TIMECODE_REGEX = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*\/\s*\d{1,2}:\d{2}(?::\d{2})?)?$/;
const SKIP_PHRASE_REGEX =
  /^(skip\s+(intro|recap|credits|ad)|next\s+episode|play|pause|mute|unmute|hd|4k|cc|auto)$/i;

const HIT_PADDING_PX = 5;
const OWN_HOST_ID = 'gloss-extension-host';
const VIDEO_CACHE_TTL_MS = 900;
const EMPTY_VIDEO_CACHE_TTL_MS = 2500;
const SUBTITLE_CACHE_TTL_MS = 450;
const SHADOW_SCAN_COOLDOWN_MS = 6000;
const MAX_SHADOW_SCAN_NODES = 3500;
const MAX_SHADOW_SCAN_MS = 8;
const MAX_CONTEXT_LENGTH = 220;

export interface SubtitleWordHit {
  word: string;
  rect: DOMRect;
  video: HTMLVideoElement | null;
  contextSentence?: string;
}

export interface NativeCueState {
  text: string;
  video: HTMLVideoElement;
  videoRect: DOMRect;
  contextSentence: string;
  start: number;
  end: number;
}

let cachedVideos: HTMLVideoElement[] = [];
let cachedVideosAt = 0;
let cachedSubtitleEls: Element[] = [];
let cachedSubtitleElsAt = 0;

let cachedShadowRoots: Set<ShadowRoot> = new Set();
let lastShadowScanAt = 0;
let shadowScanDirty = true;
let videoCacheDirty = true;
let domObserver: MutationObserver | null = null;

// Caption lines are often separate blocks with no space between them, so plain
// textContent would join the last word of one line to the first of the next.
function spacedText(el: Element): string {
  let out = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) out += node.textContent;
    else if (node instanceof Element) {
      const inline = node.tagName !== 'BR' && getComputedStyle(node).display.startsWith('inline');
      out += inline ? spacedText(node) : ' ' + spacedText(node) + ' ';
    }
  }
  return out;
}

export function cleanCueText(raw: string): string {
  return raw.replace(HTML_TAG_REGEX, '').replace(/\s+/g, ' ').trim();
}

export function tokenizeCueLine(line: string): string[] {
  return line.trim().split(/\s+/).filter(Boolean);
}

/**
 * Truncate text to maxLen on a clean word boundary with an ellipsis.
 */
function trimContextText(raw: string, maxLen = MAX_CONTEXT_LENGTH): string | undefined {
  const cleaned = cleanCueText(raw);
  if (!cleaned) return undefined;
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Extract the surrounding subtitle cue sentence for a matched element or text node.
 */
export function extractSubtitleSentence(
  el: Element | null | undefined,
  maxLen = MAX_CONTEXT_LENGTH,
): string | undefined {
  if (!el) return undefined;
  const cueContainer = el.closest?.(SUBTITLE_CUE_CONTAINER_SELECTORS);
  if (cueContainer) {
    const text = trimContextText(spacedText(cueContainer), maxLen);
    if (text && text.length >= 2) return text;
  }

  // Walk up briefly if the element holds only a single short word span.
  let current: Element | null = el;
  for (let depth = 0; depth < 3 && current; depth += 1) {
    const text = cleanCueText(current.textContent ?? '');
    if (text.length >= 12 && text.length <= maxLen * 2 && /\s/.test(text)) {
      return trimContextText(text, maxLen);
    }
    const parent: Element | null = current.parentElement;
    if (!parent || parent === document.body || parent === document.documentElement) break;
    if (IGNORED_TAGS.has(parent.tagName)) break;
    current = parent;
  }

  return trimContextText(el.textContent ?? '', maxLen);
}

/**
 * Extract the sentence surrounding a selected DOM Range (trimmed to maxLen chars).
 */
export function extractContextSentenceFromRange(
  range: Range | null | undefined,
  selectedText: string,
  maxLen = MAX_CONTEXT_LENGTH,
): string | undefined {
  if (!range || !selectedText.trim()) return undefined;

  const startNode = range.startContainer;
  let block: Element | null =
    startNode.nodeType === Node.ELEMENT_NODE ? (startNode as Element) : startNode.parentElement;

  const BLOCK_TAGS = new Set([
    'P',
    'LI',
    'BLOCKQUOTE',
    'DD',
    'DT',
    'TD',
    'TH',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'FIGCAPTION',
    'PRE',
    'ARTICLE',
    'SECTION',
    'DIV',
  ]);

  let chosen: Element | null = block;
  let depth = 0;
  while (block && depth < 5) {
    if (block === document.body || block === document.documentElement) break;
    if (IGNORED_TAGS.has(block.tagName)) break;
    const text = block.textContent ?? '';
    if (BLOCK_TAGS.has(block.tagName) && text.trim().length >= selectedText.trim().length) {
      chosen = block;
      if (text.trim().length >= 24) break;
    }
    block = block.parentElement;
    depth += 1;
  }

  const rawBlockText = (chosen?.textContent ?? startNode.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rawBlockText) return undefined;

  // If the entire block already fits comfortably, return it when it contains more than just the word.
  if (rawBlockText.length <= selectedText.trim().length + 2) return undefined;

  const needle = selectedText.trim().toLowerCase();
  const haystack = rawBlockText.toLowerCase();
  // Count the text before the selection, so a repeated word keeps its own
  // sentence even when links or emphasis split it across several nodes.
  let before = 0;
  if (chosen?.contains(range.startContainer)) {
    const lead = range.cloneRange();
    lead.selectNodeContents(chosen);
    lead.setEnd(range.startContainer, range.startOffset);
    before = lead.toString().replace(/\s+/g, ' ').trimStart().length;
  }
  const exact = haystack.indexOf(needle, Math.max(0, before - 1));
  const matchIdx = exact >= 0 ? exact : haystack.indexOf(needle);

  if (matchIdx === -1) {
    return trimContextText(rawBlockText, maxLen);
  }

  // Locate sentence boundaries around matchIdx.
  let sentenceStart = 0;
  for (let i = matchIdx - 1; i >= 0; i -= 1) {
    const ch = rawBlockText[i];
    if (
      (ch === '.' || ch === '!' || ch === '?') &&
      (i + 1 >= rawBlockText.length || /\s/.test(rawBlockText[i + 1]))
    ) {
      sentenceStart = i + 1;
      break;
    }
    if (matchIdx - i > maxLen) {
      sentenceStart = i;
      break;
    }
  }

  let sentenceEnd = rawBlockText.length;
  const matchEnd = matchIdx + needle.length;
  for (let i = matchEnd; i < rawBlockText.length; i += 1) {
    const ch = rawBlockText[i];
    if (
      (ch === '.' || ch === '!' || ch === '?') &&
      (i + 1 >= rawBlockText.length || /\s/.test(rawBlockText[i + 1]))
    ) {
      sentenceEnd = i + 1;
      break;
    }
    if (i - sentenceStart > maxLen) {
      sentenceEnd = i;
      break;
    }
  }

  let snippet = rawBlockText.slice(sentenceStart, sentenceEnd).trim();
  if (
    sentenceStart > 0 &&
    rawBlockText[sentenceStart - 1] !== '.' &&
    rawBlockText[sentenceStart - 1] !== '!' &&
    rawBlockText[sentenceStart - 1] !== '?'
  ) {
    const firstSpace = snippet.indexOf(' ');
    if (firstSpace > 0 && firstSpace < 16) snippet = snippet.slice(firstSpace + 1);
    snippet = `…${snippet}`;
  }

  return trimContextText(snippet, maxLen);
}

/**
 * Keyboard accessibility helper: true for keys that activate a focused subtitle token.
 */
export function isSubtitleActivateKey(event: { key: string }): boolean {
  return event.key === 'Enter' || event.key === ' ';
}

/**
 * Keyboard accessibility helper: move focus left/right across native subtitle cue tokens.
 */
export function focusAdjacentSubtitleToken(
  container: HTMLElement | null,
  current: HTMLElement,
  delta: -1 | 1,
): boolean {
  if (!container) return false;
  const buttons = Array.from(container.querySelectorAll<HTMLElement>('button'));
  const idx = buttons.indexOf(current);
  if (idx === -1) return false;
  const next = buttons[idx + delta];
  if (!next) return false;
  next.focus();
  return true;
}

function isPointInsideRect(x: number, y: number, rect: DOMRect, padding = HIT_PADDING_PX): boolean {
  return (
    x >= rect.left - padding &&
    x <= rect.right + padding &&
    y >= rect.top - padding &&
    y <= rect.bottom + padding
  );
}

function ensureDomObserver(): void {
  if (domObserver || typeof MutationObserver === 'undefined' || !document.documentElement) return;
  domObserver = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i += 1) {
      const added = mutations[i].addedNodes;
      for (let j = 0; j < added.length; j += 1) {
        const node = added[j];
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = node as Element;
        if (el.id === OWN_HOST_ID) continue;
        const tag = el.tagName;
        if (tag === 'VIDEO') {
          videoCacheDirty = true;
          continue;
        }
        if (el.shadowRoot || tag.includes('-')) {
          shadowScanDirty = true;
          videoCacheDirty = true;
        }
      }
    }
  });
  domObserver.observe(document.documentElement, { childList: true, subtree: true });
}

/**
 * Disconnect internal observers and clear cached DOM references.
 */
export function disposeSubtitleService(): void {
  if (domObserver) {
    domObserver.disconnect();
    domObserver = null;
  }
  cachedVideos = [];
  cachedVideosAt = 0;
  cachedSubtitleEls = [];
  cachedSubtitleElsAt = 0;
  cachedShadowRoots = new Set();
  lastShadowScanAt = 0;
  shadowScanDirty = true;
  videoCacheDirty = true;
}

function collectKnownHostShadowRoots(out: Set<ShadowRoot>): void {
  const hosts = document.querySelectorAll(KNOWN_VIDEO_HOST_SELECTORS);
  for (let i = 0; i < hosts.length; i += 1) {
    const el = hosts[i];
    if (el.id === OWN_HOST_ID) continue;
    if (el.shadowRoot) {
      out.add(el.shadowRoot);
      collectShadowRootsBounded(el.shadowRoot, out, {
        nodesVisited: 0,
        deadline: performance.now() + MAX_SHADOW_SCAN_MS,
      });
    }
  }
}

function collectShadowRootsBounded(
  root: Document | ShadowRoot,
  out: Set<ShadowRoot>,
  budget: { nodesVisited: number; deadline: number },
): void {
  if (budget.nodesVisited >= MAX_SHADOW_SCAN_NODES || performance.now() >= budget.deadline) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode() as Element | null;
  while (node) {
    budget.nodesVisited += 1;
    if (budget.nodesVisited > MAX_SHADOW_SCAN_NODES || performance.now() >= budget.deadline) {
      break;
    }
    if (node.id !== OWN_HOST_ID && node.shadowRoot) {
      if (!out.has(node.shadowRoot)) {
        out.add(node.shadowRoot);
        collectShadowRootsBounded(node.shadowRoot, out, budget);
      }
    }
    node = walker.nextNode() as Element | null;
  }
}

function getShadowRootsIfNeeded(now: number, force: boolean): Set<ShadowRoot> {
  // First check known player hosts (cheap selector query).
  const hasKnownHosts = document.querySelector(KNOWN_VIDEO_HOST_SELECTORS) !== null;
  const shouldRescan =
    force ||
    lastShadowScanAt === 0 ||
    (shadowScanDirty && now - lastShadowScanAt >= SHADOW_SCAN_COOLDOWN_MS);

  if (!shouldRescan) {
    return cachedShadowRoots;
  }

  lastShadowScanAt = now;
  shadowScanDirty = false;

  const nextRoots = new Set<ShadowRoot>();
  // Keep still-connected known roots.
  for (const root of cachedShadowRoots) {
    if (root.host.isConnected) {
      nextRoots.add(root);
    }
  }

  if (hasKnownHosts) {
    collectKnownHostShadowRoots(nextRoots);
  }

  // Only do a bounded full-document shadow scan if we still have no videos/hosts
  // and either this is the initial scan or a custom element was recently added.
  if (nextRoots.size === 0 && (hasKnownHosts || force || cachedVideos.length === 0)) {
    const budget = { nodesVisited: 0, deadline: performance.now() + MAX_SHADOW_SCAN_MS };
    collectShadowRootsBounded(document, nextRoots, budget);
  }

  cachedShadowRoots = nextRoots;
  return cachedShadowRoots;
}

/**
 * Cached discovery of <video> elements in document + open Shadow DOMs.
 * Avoids running expensive recursive DOM scans on pages without videos.
 */
export function findAllVideos(force = false): HTMLVideoElement[] {
  ensureDomObserver();

  const now = performance.now();
  const ttl = cachedVideos.length > 0 ? VIDEO_CACHE_TTL_MS : EMPTY_VIDEO_CACHE_TTL_MS;

  if (!force && !videoCacheDirty && now - cachedVideosAt < ttl) {
    // Drop disconnected video nodes cheaply.
    if (cachedVideos.length === 0 || cachedVideos.every((v) => v.isConnected)) {
      return cachedVideos;
    }
  }

  cachedVideosAt = now;
  videoCacheDirty = false;

  const out: HTMLVideoElement[] = [];
  const docVideos = document.querySelectorAll('video');
  for (let i = 0; i < docVideos.length; i += 1) {
    out.push(docVideos[i]);
  }

  // Only inspect shadow roots when no light-DOM <video> exists (or forced),
  // and strictly throttled by SHADOW_SCAN_COOLDOWN_MS.
  if (out.length === 0 || force) {
    const roots = getShadowRootsIfNeeded(now, force);
    for (const root of roots) {
      const shadowVideos = root.querySelectorAll('video');
      for (let i = 0; i < shadowVideos.length; i += 1) {
        out.push(shadowVideos[i]);
      }
    }
  }

  cachedVideos = out;
  return out;
}

function getSubtitleElements(): Element[] {
  const now = performance.now();
  if (now - cachedSubtitleElsAt < SUBTITLE_CACHE_TTL_MS) {
    return cachedSubtitleEls;
  }
  cachedSubtitleElsAt = now;

  const videos = findAllVideos();
  if (videos.length === 0) {
    cachedSubtitleEls = [];
    return cachedSubtitleEls;
  }

  const out: Element[] = [];
  const docMatches = document.querySelectorAll(SUBTITLE_SELECTORS);
  for (let i = 0; i < docMatches.length; i += 1) {
    out.push(docMatches[i]);
  }

  const checkedRoots = new Set<ShadowRoot>();
  for (let i = 0; i < videos.length; i += 1) {
    const rootNode = videos[i].getRootNode();
    if (rootNode instanceof ShadowRoot && !checkedRoots.has(rootNode)) {
      checkedRoots.add(rootNode);
      const shadowMatches = rootNode.querySelectorAll(SUBTITLE_SELECTORS);
      for (let j = 0; j < shadowMatches.length; j += 1) {
        out.push(shadowMatches[j]);
      }
    }
  }

  cachedSubtitleEls = out;
  return out;
}

function isElementVisible(el: Element, knownRect?: DOMRect): boolean {
  const rect = knownRect ?? el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
}

function isInsideInteractiveChrome(el: Element, cache: Map<Element, boolean>): boolean {
  const cached = cache.get(el);
  if (cached !== undefined) return cached;

  let result = false;
  if (IGNORED_TAGS.has(el.tagName)) {
    result = true;
  } else {
    const role = el.getAttribute('role');
    if (
      role === 'button' ||
      role === 'slider' ||
      role === 'menu' ||
      role === 'menuitem' ||
      role === 'toolbar'
    ) {
      result = true;
    } else if (el.parentElement) {
      result = isInsideInteractiveChrome(el.parentElement, cache);
    }
  }

  cache.set(el, result);
  return result;
}

function hitTestTextNodes(
  container: Element,
  x: number,
  y: number,
  video: HTMLVideoElement | null,
  range: Range,
): SubtitleWordHit | null {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const parentEl = node.parentElement;
    if (parentEl && !IGNORED_TAGS.has(parentEl.tagName)) {
      const raw = node.textContent ?? '';
      const trimmed = raw.trim();
      if (trimmed && !TIMECODE_REGEX.test(trimmed) && !SKIP_PHRASE_REGEX.test(trimmed)) {
        WORD_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null = WORD_REGEX.exec(raw);
        while (match) {
          const word = match[0];
          const start = match.index;
          const end = start + word.length;
          try {
            range.setStart(node, start);
            range.setEnd(node, end);
            const rects = range.getClientRects();
            for (let i = 0; i < rects.length; i += 1) {
              const rect = rects[i];
              if (rect.width > 0 && rect.height > 0 && isPointInsideRect(x, y, rect)) {
                return {
                  word,
                  rect: new DOMRect(rect.left, rect.top, rect.width, rect.height),
                  video,
                  contextSentence: extractSubtitleSentence(parentEl),
                };
              }
            }
          } catch {
            // Ignore transient detached text nodes during live caption updates.
          }
          match = WORD_REGEX.exec(raw);
        }
      }
    }
    node = walker.nextNode();
  }
  return null;
}

function findOverlayWordInsideVideo(
  video: HTMLVideoElement,
  videoRect: DOMRect,
  x: number,
  y: number,
  range: Range,
): SubtitleWordHit | null {
  // Conservative subtitle zone: lower 58% of the video, excluding very bottom control strip.
  if (y < videoRect.top + videoRect.height * 0.42 || y > videoRect.bottom - 14) return null;
  if (x < videoRect.left + 12 || x > videoRect.right - 12) return null;

  let container: Element | ShadowRoot = video;
  for (let i = 0; i < 4; i += 1) {
    const parent: Node | null = container.parentNode;
    if (!parent || parent === document.body || parent === document.documentElement) break;
    if (parent instanceof ShadowRoot) {
      container = parent;
      break;
    }
    if (parent instanceof Element) {
      const pRect = parent.getBoundingClientRect();
      if (pRect.width > videoRect.width * 1.35 && pRect.height > videoRect.height * 1.5) break;
      container = parent;
    } else {
      break;
    }
  }

  const chromeCache = new Map<Element, boolean>();
  const videoCenterX = videoRect.left + videoRect.width / 2;
  const maxCenterOffset = videoRect.width * 0.38;
  const maxOverlayHeight = videoRect.height * 0.35;

  const candidates = container.querySelectorAll('div, span, p');
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i];
    if (el.id === OWN_HOST_ID || el === video) continue;

    // Fast non-layout checks first.
    let hasDirectText = false;
    for (let c = 0; c < el.childNodes.length; c += 1) {
      const child = el.childNodes[c];
      if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        hasDirectText = true;
        break;
      }
    }
    if (!hasDirectText) continue;

    const text = el.textContent?.trim() ?? '';
    if (!text || text.length < 2 || text.length > 180) continue;
    if (TIMECODE_REGEX.test(text) || SKIP_PHRASE_REGEX.test(text)) continue;
    if (isInsideInteractiveChrome(el, chromeCache)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.height > maxOverlayHeight) continue;
    if (!isPointInsideRect(x, y, rect, 6)) continue;

    // Subtitles are generally centered horizontally within the video frame.
    const centerX = rect.left + rect.width / 2;
    if (Math.abs(centerX - videoCenterX) > maxCenterOffset) continue;

    if (!isElementVisible(el, rect)) continue;

    const hit = hitTestTextNodes(el, x, y, video, range);
    if (hit) return hit;
  }

  return null;
}

// Let the player own ordinary selections, even with double-click lookup enabled.
export function isCaptionSelection(range: Range) {
  const element =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  if (!element?.closest(SUBTITLE_SELECTORS)) return false;
  const rect = range.getBoundingClientRect();
  return findAllVideos().some((video) =>
    isPointInsideRect(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      video.getBoundingClientRect(),
    ),
  );
}

export function hasVisibleDomSubtitle(): boolean {
  return visibleDomSubtitle() !== undefined;
}

export function visibleDomSubtitle(): Element | undefined {
  if (findAllVideos().length === 0) return undefined;
  const elements = getSubtitleElements();
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    if (el.textContent?.trim() && isElementVisible(el)) return el;
  }
  return undefined;
}

export function findSubtitleWordAtPoint(x: number, y: number): SubtitleWordHit | null {
  const videos = findAllVideos();
  if (videos.length === 0) return null;

  // Quick spatial bail-out: skip all DOM work when pointer isn't over any video.
  let targetVideo: HTMLVideoElement | null = null;
  let targetVideoRect: DOMRect | null = null;
  for (let i = 0; i < videos.length; i += 1) {
    const video = videos[i];
    const rect = video.getBoundingClientRect();
    if (rect.width >= 160 && rect.height >= 100 && isPointInsideRect(x, y, rect, 24)) {
      targetVideo = video;
      targetVideoRect = rect;
      break;
    }
  }
  if (!targetVideo || !targetVideoRect) return null;

  const range = document.createRange();

  // Fast path: known subtitle/caption selectors.
  const elements = getSubtitleElements();
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    if (!el.textContent?.trim()) continue;
    const elRect = el.getBoundingClientRect();
    if (elRect.width === 0 || elRect.height === 0) continue;
    if (!isPointInsideRect(x, y, elRect, 8)) continue;
    if (!isElementVisible(el, elRect)) continue;

    const hit = hitTestTextNodes(el, x, y, targetVideo, range);
    if (hit) return hit;
  }

  // Fallback path: centered non-chrome text overlay in the lower half of the video.
  return findOverlayWordInsideVideo(targetVideo, targetVideoRect, x, y, range);
}

export function getActiveNativeCue(): NativeCueState | null {
  const videos = findAllVideos();
  if (videos.length === 0) return null;

  // Only check native text tracks before querying DOM subtitle visibility.
  let found: NativeCueState | null = null;
  for (let i = 0; i < videos.length; i += 1) {
    const video = videos[i];
    const tracks = video.textTracks;
    if (!tracks || tracks.length === 0) continue;

    let hasShowingCue = false;
    const lines: string[] = [];
    let start = Infinity;
    let end = 0;
    for (let t = 0; t < tracks.length; t += 1) {
      const track = tracks[t];
      if (track.mode !== 'showing') continue;
      if (track.kind !== 'subtitles' && track.kind !== 'captions') continue;
      const cues = track.activeCues;
      if (!cues || cues.length === 0) continue;
      hasShowingCue = true;

      for (let j = 0; j < cues.length; j += 1) {
        const cue = cues[j] as VTTCue;
        if (typeof cue?.text === 'string') {
          const cleaned = cleanCueText(cue.text);
          if (!cleaned) continue;
          lines.push(cleaned);
          start = Math.min(start, cue.startTime);
          end = Math.max(end, cue.endTime);
        }
      }
    }

    if (!hasShowingCue || lines.length === 0) continue;

    const videoRect = video.getBoundingClientRect();
    if (videoRect.width < 160 || videoRect.height < 100) continue;

    const joined = lines.join(' ');
    found = {
      text: joined,
      video,
      videoRect: new DOMRect(videoRect.left, videoRect.top, videoRect.width, videoRect.height),
      contextSentence: trimContextText(joined) ?? joined.slice(0, MAX_CONTEXT_LENGTH),
      start,
      end,
    };
    break;
  }

  if (!found) return null;
  if (hasVisibleDomSubtitle()) return null;
  return found;
}
