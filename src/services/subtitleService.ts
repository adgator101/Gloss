/**
 * Subtitle detection & word hit-testing for:
 * 1) Known streaming player caption selectors (YouTube, Netflix, Prime, Disney+,
 *    Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, etc.)
 * 2) Universal DOM / open Shadow DOM geometric fallback for custom players
 *    (e.g., Vidarium or hashed/obfuscated class-name overlays)
 * 3) Native HTML5 <video> <track> WebVTT cues
 */

const SUBTITLE_SELECTORS = [
  // YouTube
  '.ytp-caption-segment',
  // Netflix
  '.player-timedtext-text-container',
  '.player-timedtext span',
  // Amazon Prime Video
  '.atvwebplayersdk-captions-text',
  // Disney+
  '.dss-subtitle-renderer-line',
  '.dss-subtitle-renderer-cue',
  // Hulu
  '.caption-text-box',
  // Apple TV+
  '.subtitle-text',
  // Vidstack / Artplayer / DPlayer / Flowplayer / Clappr / MediaElement
  'media-captions',
  '.vds-captions',
  '.art-subtitle',
  '.dplayer-subtitle',
  '.fp-captions',
  '.mejs__captions-layer',
  '[data-cl-cc]',
  // Video.js / Plyr / JW Player / Shaka / Bitmovin
  '.vjs-text-track-cue',
  '.vjs-text-track-display > div > div',
  '.plyr__caption',
  '.jw-text-track-cue',
  '.jw-captions',
  '.shaka-text-container span',
  '.bmpui-ui-subtitle-label',
  // Broad attribute/class patterns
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
const HIT_PADDING_PX = 5;
const OWN_HOST_ID = 'word-explainer-host';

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

/**
 * Strip simple WebVTT formatting tags like <i>, <b>, <c.color>, <00:01.000>.
 */
export function cleanCueText(raw: string): string {
  return raw.replace(HTML_TAG_REGEX, '').replace(/\s+/g, ' ').trim();
}

/**
 * Split a caption line into lookupable word tokens while preserving display text.
 */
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

function isElementVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
}

/**
 * Collect all <video> elements inside the document and any open Shadow DOMs.
 */
export function findAllVideos(root: Document | ShadowRoot = document, out: HTMLVideoElement[] = []): HTMLVideoElement[] {
  const videos = root.querySelectorAll('video');
  for (const video of videos) {
    out.push(video);
  }

  const allElements = root.querySelectorAll('*');
  for (const el of allElements) {
    if (el.id === OWN_HOST_ID) continue;
    if (el.shadowRoot) {
      findAllVideos(el.shadowRoot, out);
    }
  }
  return out;
}

/**
 * Collect matching subtitle elements inside a root and any open Shadow DOMs.
 */
function querySubtitleElements(root: Document | ShadowRoot | Element, out: Element[] = []): Element[] {
  const matched = root.querySelectorAll(SUBTITLE_SELECTORS);
  for (const el of matched) {
    out.push(el);
  }

  const elements = root.querySelectorAll('*');
  for (const el of elements) {
    if (el.id === OWN_HOST_ID) continue;
    if (el.shadowRoot) {
      querySubtitleElements(el.shadowRoot, out);
    }
  }
  return out;
}

/**
 * Find the video element most likely associated with a coordinate.
 */
export function findNearestVideo(x: number, y: number, videos?: HTMLVideoElement[]): HTMLVideoElement | null {
  const list = videos ?? findAllVideos();
  if (list.length === 0) return null;

  const containing = list.find((video) => isPointInsideRect(x, y, video.getBoundingClientRect(), 24));
  if (containing) return containing;

  const playing = list.find((video) => !video.paused && !video.ended);
  if (playing) return playing;

  let best: HTMLVideoElement | null = null;
  let bestArea = 0;
  for (const video of list) {
    const rect = video.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > bestArea) {
      bestArea = area;
      best = video;
    }
  }
  return best;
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
      const value = node.textContent ?? '';
      if (value.trim() && !TIMECODE_REGEX.test(value.trim())) {
        WORD_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null = WORD_REGEX.exec(value);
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
          match = WORD_REGEX.exec(value);
        }
      }
    }
    node = walker.nextNode();
  }
  return null;
}

function isInsideInteractiveChrome(el: Element): boolean {
  let current: Element | null = el;
  while (current) {
    if (IGNORED_TAGS.has(current.tagName)) return true;
    const role = current.getAttribute('role');
    if (role === 'button' || role === 'slider' || role === 'menu' || role === 'menuitem' || role === 'toolbar') {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Fallback geometric hit-tester for custom video players whose subtitle elements
 * don't use standard class names (e.g., obfuscated React/Tailwind overlays).
 */
function findOverlayWordInsideVideo(
  video: HTMLVideoElement,
  x: number,
  y: number,
  range: Range,
): SubtitleWordHit | null {
  const videoRect = video.getBoundingClientRect();
  if (videoRect.width < 160 || videoRect.height < 100) return null;
  // Subtitles sit in the lower ~70% of the video frame (above the very bottom edge chrome).
  if (y < videoRect.top + videoRect.height * 0.25 || y > videoRect.bottom - 4) return null;
  if (x < videoRect.left || x > videoRect.right) return null;

  // Walk up a few ancestors (stopping at player wrapper) to find sibling overlay layers.
  let container: Element | ShadowRoot = video;
  for (let i = 0; i < 5; i += 1) {
    const parent: Node | null = container.parentNode;
    if (!parent || parent === document.body || parent === document.documentElement) break;
    if (parent instanceof ShadowRoot) {
      container = parent;
      break;
    }
    if (parent instanceof Element) {
      const pRect = parent.getBoundingClientRect();
      // Stop if ancestor is drastically larger than the video player.
      if (pRect.width > videoRect.width * 1.4 && pRect.height > videoRect.height * 1.6) break;
      container = parent;
    } else {
      break;
    }
  }

  const stack: Array<Element | ShadowRoot> = [container];
  while (stack.length > 0) {
    const scope = stack.pop();
    if (!scope) continue;
    const candidates = scope.querySelectorAll('*');
    for (const el of candidates) {
      if (el.id === OWN_HOST_ID || el === video) continue;
      if (el.shadowRoot) {
        stack.push(el.shadowRoot);
      }
      if (isInsideInteractiveChrome(el)) continue;

      // Only inspect elements that directly own text nodes (avoid scanning huge layout wrappers).
      let hasDirectText = false;
      for (const child of el.childNodes) {
        if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
          hasDirectText = true;
          break;
        }
      }
      if (!hasDirectText) continue;

      const text = el.textContent?.trim() ?? '';
      if (!text || text.length > 180 || TIMECODE_REGEX.test(text)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height > videoRect.height * 0.45) continue;
      if (!isPointInsideRect(x, y, rect, 8)) continue;

      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.05) {
        continue;
      }

      const hit = hitTestTextNodes(el, x, y, video, range);
      if (hit) return hit;
    }
  }

  return null;
}

/**
 * Check if any DOM subtitle overlay is currently visible on the page.
 * Used to avoid rendering duplicate native <track> bars when a player renders
 * its own DOM captions alongside an active TextTrack.
 */
export function hasVisibleDomSubtitle(): boolean {
  const elements = querySubtitleElements(document);
  for (const el of elements) {
    if (el.textContent?.trim() && isElementVisible(el)) {
      return true;
    }
  }
  return false;
}

/**
 * Hit-test known subtitle selectors first, then fall back to inspecting
 * non-chrome text overlays positioned over any visible <video> element.
 */
export function findSubtitleWordAtPoint(x: number, y: number): SubtitleWordHit | null {
  const videos = findAllVideos();
  if (videos.length === 0) return null;

  const range = document.createRange();

  // Fast path: known subtitle/caption selectors (including open Shadow DOMs).
  const elements = querySubtitleElements(document);
  for (const el of elements) {
    if (!el.textContent?.trim()) continue;
    const elRect = el.getBoundingClientRect();
    if (elRect.width === 0 || elRect.height === 0) continue;
    if (!isPointInsideRect(x, y, elRect, 8)) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) <= 0.05) {
      continue;
    }

    const hit = hitTestTextNodes(el, x, y, findNearestVideo(x, y, videos), range);
    if (hit) return hit;
  }

  // Fallback path: any short text overlay rendered over the lower part of a <video>.
  for (const video of videos) {
    const hit = findOverlayWordInsideVideo(video, x, y, range);
    if (hit) return hit;
  }

  return null;
}

/**
 * Extract the currently active native HTML5 <track> cue text across visible videos.
 * Only returns a cue if no custom DOM subtitle overlay is already visible.
 */
export function getActiveNativeCue(): NativeCueState | null {
  if (hasVisibleDomSubtitle()) return null;

  const videos = findAllVideos();
  for (const video of videos) {
    const videoRect = video.getBoundingClientRect();
    if (videoRect.width < 120 || videoRect.height < 80) continue;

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
