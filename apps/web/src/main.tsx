import { monitorClient } from '../../../packages/account/src/diagnostics.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './studio.css';
import { accounts, extensionPage } from '../../../packages/account/src/account.ts';
import { AccountGate } from './AccountGate.tsx';
import App from './App.tsx';
import { upgradeAddress } from './route.ts';

upgradeAddress();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {accounts ? (
      <AccountGate>
        <App />
      </AccountGate>
    ) : (
      <App />
    )}
  </StrictMode>,
);

monitorClient(extensionPage ? 'extension' : 'studio');
