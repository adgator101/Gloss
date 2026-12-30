import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { accounts, inspectAccount, ACCOUNT_CHANGE } from '../../../packages/account/src/account.ts';
import './index.css';
import ToolBarUI from './ToolBarUI';

export function Popup() {
  const [stage, setStage] = useState(accounts ? 'loading' : 'ready');
  useEffect(() => {
    if (!accounts) return;
    let live = true;
    const reset = () => location.reload();
    function changed(changes: Record<string, unknown>, area: string) {
      if (area === 'session' && changes.glossAccount) reset();
    }
    void inspectAccount()
      .then((state) => {
        if (live) setStage(state.stage);
      })
      .catch(() => {
        if (live) setStage('signin');
      });
    chrome.storage.onChanged.addListener(changed);
    window.addEventListener(ACCOUNT_CHANGE, reset);
    return () => {
      live = false;
      chrome.storage.onChanged.removeListener(changed);
      window.removeEventListener(ACCOUNT_CHANGE, reset);
    };
  }, []);
  if (stage === 'ready') return <ToolBarUI />;
  return (
    <main style={{ padding: 28, width: 340, color: '#212144' }}>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>Gloss</h1>
      {stage === 'loading' ? (
        <p>Opening your account…</p>
      ) : (
        <>
          <p style={{ margin: '16px 0' }}>
            Open Studio to link or unlock your account and practice your words.
          </p>
          <button
            style={{
              padding: '10px 16px',
              borderRadius: 10,
              background: '#4842da',
              color: 'white',
            }}
            type="button"
            onClick={() =>
              void chrome.tabs.create({ url: chrome.runtime.getURL('studio/index.html') })
            }
          >
            Open Studio
          </button>
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
