import { listenForApproval } from './services/connect';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import FloatingToolTip from './FloatingToolTip';
import { disposeSubtitleService } from './services/subtitleService';

const HOST_ID = 'gloss-extension-host';
const MIN_FRAME_WIDTH = 140;
const MIN_FRAME_HEIGHT = 80;
const RESIZE_DEBOUNCE_MS = 250;

function isExtensionContextValid(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

function getFullscreenParent(): Element | null {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return (
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    document.documentElement ||
    document.body
  );
}

function shouldMountInFrame(): boolean {
  if (window === window.top) return true;
  // Skip tiny tracking/ad iframes while still mounting inside embedded players and frames.
  return window.innerWidth >= MIN_FRAME_WIDTH && window.innerHeight >= MIN_FRAME_HEIGHT;
}

let activeCleanup: (() => void) | null = null;
let resizeTimer: number | null = null;
let awaitingResize = false;

function handleDeferredResize() {
  if (!isExtensionContextValid()) {
    stopDeferredResizeListener();
    activeCleanup?.();
    return;
  }
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    if (shouldMountInFrame()) {
      stopDeferredResizeListener();
      mountGloss();
    }
  }, RESIZE_DEBOUNCE_MS);
}

function stopDeferredResizeListener() {
  if (resizeTimer !== null) {
    window.clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  if (awaitingResize) {
    window.removeEventListener('resize', handleDeferredResize);
    awaitingResize = false;
  }
}

function mountGloss() {
  if (!isExtensionContextValid()) return;
  if (document.getElementById(HOST_ID)) return;

  if (!shouldMountInFrame()) {
    // Watch for iframes that start hidden/tiny and expand later (e.g., lazy video embeds).
    if (!awaitingResize) {
      awaitingResize = true;
      window.addEventListener('resize', handleDeferredResize, { passive: true });
    }
    return;
  }

  stopDeferredResizeListener();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';

  const shadowRoot = host.attachShadow({ mode: 'closed' });

  // Shadow DOM isolates host page styles, so keep required keyframes and focus rings self-contained.
  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }
    button:focus-visible,
    a:focus-visible,
    input:focus-visible,
    [tabindex]:focus-visible {
      outline: 2px solid #3b82f6;
      outline-offset: 2px;
    }
    @keyframes gloss-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.42; }
    }
    @keyframes gloss-pop {
      0% { opacity: 0; transform: scale(0.95) translateY(4px); }
      100% { opacity: 1; transform: scale(1) translateY(0); }
    }
    @keyframes gloss-pill-in {
      0% { opacity: 0; transform: scale(0.85); }
      100% { opacity: 1; transform: scale(1); }
    }
  `;
  shadowRoot.appendChild(style);
  // Players listen for Space and the arrow keys. Keep keys used in the card there.
  for (const type of ['keydown', 'keypress', 'keyup'])
    host.addEventListener(type, (event) => event.stopPropagation());

  const mountPoint = document.createElement('div');
  mountPoint.style.cssText = 'position: fixed; inset: 0; pointer-events: none;';
  shadowRoot.appendChild(mountPoint);

  const parent = getFullscreenParent();
  if (!parent) return;
  parent.appendChild(host);

  const reparentToFullscreen = () => {
    const targetParent = getFullscreenParent();
    if (targetParent && host.parentElement !== targetParent) {
      targetParent.appendChild(host);
    }
  };
  document.addEventListener('fullscreenchange', reparentToFullscreen);
  document.addEventListener('webkitfullscreenchange', reparentToFullscreen);

  let root: Root | null = createRoot(mountPoint);
  let disposed = false;

  const unmountGloss = () => {
    if (disposed) return;
    disposed = true;
    stopDeferredResizeListener();
    document.removeEventListener('fullscreenchange', reparentToFullscreen);
    document.removeEventListener('webkitfullscreenchange', reparentToFullscreen);
    disposeSubtitleService();
    if (root) {
      root.unmount();
      root = null;
    }
    host.remove();
    if (activeCleanup === unmountGloss) {
      activeCleanup = null;
    }
  };

  activeCleanup = unmountGloss;
  root.render(<FloatingToolTip onContextInvalidated={unmountGloss} />);
}

mountGloss();

listenForApproval();
