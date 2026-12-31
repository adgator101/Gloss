import { monitorClient } from '../../../packages/account/src/diagnostics.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { accounts } from '../../../packages/account/src/account.ts';
import { Door } from './Door';
import { Popup } from './Popup';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {accounts ? (
      <Door>
        <Popup />
      </Door>
    ) : (
      <Popup />
    )}
  </StrictMode>,
);

monitorClient('extension');
