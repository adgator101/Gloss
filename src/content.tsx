import { createRoot } from 'react-dom/client';
import FloatingToolTip from './FloatingToolTip';

const HOST_ID = 'word-explainer-host';

function getFullscreenParent(): Element {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return doc.fullscreenElement || doc.webkitFullscreenElement || document.documentElement || document.body;
}

function shouldMountInFrame(): boolean {
  if (window === window.top) return true;
  // Skip tiny tracking/ad iframes while still mounting inside embedded video players.
  return window.innerWidth >= 200 && window.innerHeight >= 120;
}

function mountWordExplainer() {
  if (!shouldMountInFrame()) return;
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';

  const shadowRoot = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }
    @keyframes we-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
  `;
  shadowRoot.appendChild(style);

  const mountPoint = document.createElement('div');
  mountPoint.style.cssText = 'position: fixed; inset: 0; pointer-events: none;';
  shadowRoot.appendChild(mountPoint);

  getFullscreenParent().appendChild(host);

  // Keep the tooltip and subtitle overlay visible inside Fullscreen API video players.
  const reparentToFullscreen = () => {
    const targetParent = getFullscreenParent();
    if (targetParent && host.parentElement !== targetParent) {
      targetParent.appendChild(host);
    }
  };
  document.addEventListener('fullscreenchange', reparentToFullscreen);
  document.addEventListener('webkitfullscreenchange', reparentToFullscreen);

  const root = createRoot(mountPoint);
  root.render(<FloatingToolTip />);
}

mountWordExplainer();
