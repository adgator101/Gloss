import { createContext } from 'react';

export const Feel = createContext<{ muted: boolean; toggle: () => void }>({
  muted: false,
  toggle: () => {},
});

export const calm = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
