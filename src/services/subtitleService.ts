/**
 * Performance-first subtitle detection & word hit-testing.
 * - Caches <video> and caption element lookups so mousemove stays near-zero overhead.
 * - Supports YouTube, Netflix, Prime, Disney+, Hulu, Apple TV+, Video.js, Plyr,
 *   JW Player, Vidstack, Artplayer, DPlayer, Flowplayer, Clappr, MediaElement,
 *   Shaka, Bitmovin, open Shadow DOMs, native HTML5 <track> cues, and a conservative
 *   overlay fallback for custom video players (like Vidarium).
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
const SKIP_PHRASE_REGEX = /^(skip\s+(intro|recap|credits|ad)|next\s+episode|play|pause|mute|unmute|hd|4k|cc|auto)$/i;
const HIT_PADDING_PX = 5;
const OWN_HOST_ID = 'gloss-extension-host';
const CACHE_TTL_MS = 450;

export interface SubtitleWordHit {
  word: string;
  rect: DOMRect;
  video: HTMLVideoElement | null;
}

export interface NativeCueState {
  text: string;
  video: HTMLVideoElement;
  videoRect: DOMRect;
}

let cachedVideos: HTMLVideoElement[] = [];
let cachedVideosAt = 0;
let cachedSubtitleEls: Element[] = [];
let cachedSubtitleElsAt = 0;

export function cleanCueText(raw: string): string {
  return raw.replace(HTML_TAG_REGEX, '').replace(/\s+/g, ' ').trim();
}

export function tokenizeCueLine(line: string): string[] {
  return line.trim().split(/\s+/).filter(Boolean);
}

function isPointInsideRect(x: number, y: number, rect: DOMRect, padding = HIT_PADDING_PX): boolean {
  return (
    x >= rect.left - padding &&
    x <= rect.right + padding &&
    y >= rect.top - padding &&
    y <= rect.bottom + padding
  );
}

function collectShadowRoots(root: Document | ShadowRoot, out: ShadowRoot[] = []): ShadowRoot[] {
  // Limit shadow-root crawling only to elements that are likely custom players/widgets.
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el.id === OWN_HOST_ID) continue;
    if (el.shadowRoot) {
      out.push(el.shadowRoot);
      collectShadowRoots(el.shadowRoot, out);
    }
  }
  return out;
}

/**
 * Cached discovery of <video> elements in document + open Shadow DOMs.
 */
export function findAllVideos(force = false): HTMLVideoElement[] {
  const now = performance.now();
  if (!force && now - cachedVideosAt < CACHE_TTL_MS) {
    return cachedVideos;
  }
  cachedVideosAt = now;

  const out: HTMLVideoElement[] = [];
  const docVideos = document.querySelectorAll('video');
  for (const v of docVideos) out.push(v);

  // Only crawl shadow roots if we didn't find a large visible document video,
  // or when there are custom elements on the page.
  if (out.length === 0) {
    const roots = collectShadowRoots(document);
    for (const root of roots) {
      const shadowVideos = root.querySelectorAll('video');
      for (const v of shadowVideos) out.push(v);
    }
  }

  cachedVideos = out;
  return out;
}

function getSubtitleElements(): Element[] {
  const now = performance.now();
  if (now - cachedSubtitleElsAt < CACHE_TTL_MS) {
    return cachedSubtitleEls;
  }
  cachedSubtitleElsAt = now;

  const out: Element[] = [];
  const docMatches = document.querySelectorAll(SUBTITLE_SELECTORS);
  for (const el of docMatches) out.push(el);

  // Check shadow roots only when a video is present.
  const videos = findAllVideos();
  for (const video of videos) {
    const rootNode = video.getRootNode();
    if (rootNode instanceof ShadowRoot) {
      const shadowMatches = rootNode.querySelectorAll(SUBTITLE_SELECTORS);
      for (const el of shadowMatches) out.push(el);
    }
  }

  cachedSubtitleEls = out;
  return out;
}

function isElementVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
}

function isInsideInteractiveChrome(el: Element): boolean {
  let current: Element | null = el;
  while (current) {
    if (IGNORED_TAGS.has(current.tagName)) return true;
    const role = current.getAttribute('role');
    if (
      role === 'button' ||
      role === 'slider' ||
      role === 'menu' ||
      role === 'menuitem' ||
      role === 'toolbar'
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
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
            for (const rect of rects) {
              if (rect.width > 0 && rect.height > 0 && isPointInsideRect(x, y, rect)) {
                return {
                  word,
                  rect: new DOMRect(rect.left, rect.top, rect.width, rect.height),
                  video,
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

  const candidates = container.querySelectorAll('div, span, p');
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i];
    if (el.id === OWN_HOST_ID || el === video) continue;
    if (isInsideInteractiveChrome(el)) continue;

    // Require direct text content (skips layout wrappers).
    let hasDirectText = false;
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        hasDirectText = true;
        break;
      }
    }
    if (!hasDirectText) continue;

    const text = el.textContent?.trim() ?? '';
    if (!text || text.length < 2 || text.length > 180) continue;
    if (TIMECODE_REGEX.test(text) || SKIP_PHRASE_REGEX.test(text)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (rect.height > videoRect.height * 0.35) continue;
    if (!isPointInsideRect(x, y, rect, 6)) continue;

    // Subtitles are generally centered horizontally within the video frame.
    const centerX = rect.left + rect.width / 2;
    const videoCenterX = videoRect.left + videoRect.width / 2;
    if (Math.abs(centerX - videoCenterX) > videoRect.width * 0.38) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.05) {
      continue;
    }

    const hit = hitTestTextNodes(el, x, y, video, range);
    if (hit) return hit;
  }

  return null;
}

export function hasVisibleDomSubtitle(): boolean {
  const elements = getSubtitleElements();
  for (const el of elements) {
    if (el.textContent?.trim() && isElementVisible(el)) {
      return true;
    }
  }
  return false;
}

export function findSubtitleWordAtPoint(x: number, y: number): SubtitleWordHit | null {
  const videos = findAllVideos();
  if (videos.length === 0) return null;

  // Quick spatial bail-out: skip all DOM work when pointer isn't over any video!
  let targetVideo: HTMLVideoElement | null = null;
  let targetVideoRect: DOMRect | null = null;
  for (const video of videos) {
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
  for (const el of elements) {
    if (!el.textContent?.trim()) continue;
    const elRect = el.getBoundingClientRect();
    if (elRect.width === 0 || elRect.height === 0) continue;
    if (!isPointInsideRect(x, y, elRect, 8)) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.05) {
      continue;
    }

    const hit = hitTestTextNodes(el, x, y, targetVideo, range);
    if (hit) return hit;
  }

  // Fallback path: centered non-chrome text overlay in the lower half of the video.
  return findOverlayWordInsideVideo(targetVideo, targetVideoRect, x, y, range);
}

export function getActiveNativeCue(): NativeCueState | null {
  const videos = findAllVideos();
  if (videos.length === 0) return null;
  if (hasVisibleDomSubtitle()) return null;

  for (const video of videos) {
    const videoRect = video.getBoundingClientRect();
    if (videoRect.width < 160 || videoRect.height < 100) continue;

    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      if (track.mode !== 'showing') continue;
      if (track.kind !== 'subtitles' && track.kind !== 'captions') continue;
      const cues = track.activeCues;
      if (!cues || cues.length === 0) continue;

      const lines: string[] = [];
      for (let j = 0; j < cues.length; j += 1) {
        const cue = cues[j] as VTTCue;
        if (typeof cue?.text === 'string') {
          const cleaned = cleanCueText(cue.text);
          if (cleaned) lines.push(cleaned);
        }
      }

      if (lines.length > 0) {
        return {
          text: lines.join(' '),
          video,
          videoRect: new DOMRect(videoRect.left, videoRect.top, videoRect.width, videoRect.height),
        };
      }
    }
  }

  return null;
}
