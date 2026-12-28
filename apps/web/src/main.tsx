import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './dashboard.css';
import { accounts } from '../../../packages/account/src/account.ts';
import { AccountGate } from './Account.tsx';
import App from './App.tsx';
import './studio.css';
import './trail.css';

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
