import { createRoot } from 'react-dom/client';
import FloatingToolTip from './FloatingToolTip';

const HOST_ID = 'gloss-extension-host';

function getFullscreenParent(): Element {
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
  // Skip tiny tracking/ad iframes while still mounting inside Gemini Artifacts and movie players.
  return window.innerWidth >= 140 && window.innerHeight >= 80;
}

function mountGloss() {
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

  const root = createRoot(mountPoint);
  root.render(<FloatingToolTip />);
}

mountGloss();
