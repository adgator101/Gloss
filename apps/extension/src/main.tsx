import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import ToolBarUI from './ToolBarUI';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToolBarUI />
  </StrictMode>,
);
