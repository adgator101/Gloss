import type { ThemeMode } from '../types/wordType';

export type ResolvedTheme = 'light' | 'dark';

export interface ThemeTokens {
  mode: ResolvedTheme;
  bg: string;
  surface: string;
  surfaceAlt: string;
  surfaceHover: string;
  border: string;
  borderSubtle: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentBorder: string;
  accentText: string;
  bookmarkActive: string;
  bookmarkBg: string;
  success: string;
  successBg: string;
  danger: string;
  dangerBg: string;
  dangerBorder: string;
  pillBg: string;
  pillText: string;
  pillHoverBg: string;
  skeleton: string;
  shadow: string;
  dropShadow: string;
}

export const LIGHT_THEME: ThemeTokens = {
  mode: 'light',
  bg: '#f8fafc',
  surface: '#ffffff',
  surfaceAlt: '#f1f5f9',
  surfaceHover: '#e2e8f0',
  border: '#e2e8f0',
  borderSubtle: '#f1f5f9',
  text: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#64748b',
  textSubtle: '#94a3b8',
  accent: '#2563eb',
  accentHover: '#1d4ed8',
  accentSoft: '#eff6ff',
  accentBorder: '#bfdbfe',
  accentText: '#1d4ed8',
  bookmarkActive: '#d97706',
  bookmarkBg: '#fef3c7',
  success: '#15803d',
  successBg: '#dcfce7',
  danger: '#b91c1c',
  dangerBg: '#fef2f2',
  dangerBorder: '#fecaca',
  pillBg: '#f1f5f9',
  pillText: '#334155',
  pillHoverBg: '#e2e8f0',
  skeleton: '#e2e8f0',
  shadow: '0 18px 44px rgba(15, 23, 42, 0.16), 0 4px 14px rgba(15, 23, 42, 0.08)',
  dropShadow: 'drop-shadow(0 12px 28px rgba(15, 23, 42, 0.18)) drop-shadow(0 2px 6px rgba(15, 23, 42, 0.08))',
};

export const DARK_THEME: ThemeTokens = {
  mode: 'dark',
  bg: '#0b1120',
  surface: '#111827',
  surfaceAlt: '#1e293b',
  surfaceHover: '#334155',
  border: '#263244',
  borderSubtle: '#1e293b',
  text: '#f8fafc',
  textSecondary: '#cbd5e1',
  textMuted: '#94a3b8',
  textSubtle: '#64748b',
  accent: '#3b82f6',
  accentHover: '#60a5fa',
  accentSoft: 'rgba(59, 130, 246, 0.14)',
  accentBorder: 'rgba(96, 165, 250, 0.35)',
  accentText: '#93c5fd',
  bookmarkActive: '#fbbf24',
  bookmarkBg: 'rgba(251, 191, 36, 0.16)',
  success: '#4ade80',
  successBg: 'rgba(74, 222, 128, 0.14)',
  danger: '#f87171',
  dangerBg: 'rgba(248, 113, 113, 0.12)',
  dangerBorder: 'rgba(248, 113, 113, 0.3)',
  pillBg: '#1e293b',
  pillText: '#cbd5e1',
  pillHoverBg: '#334155',
  skeleton: '#1e293b',
  shadow: '0 22px 50px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(0, 0, 0, 0.35)',
  dropShadow: 'drop-shadow(0 16px 32px rgba(0, 0, 0, 0.55)) drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35))',
};

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function getThemeTokens(mode: ThemeMode): ThemeTokens {
  return resolveTheme(mode) === 'dark' ? DARK_THEME : LIGHT_THEME;
}
