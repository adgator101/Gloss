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
  focusRing: string;
  bookmarkActive: string;
  bookmarkBg: string;
  success: string;
  successBg: string;
  successBorder: string;
  warning: string;
  warningBg: string;
  warningBorder: string;
  info: string;
  infoBg: string;
  infoBorder: string;
  mastered: string;
  masteredBg: string;
  masteredBorder: string;
  danger: string;
  dangerBg: string;
  dangerBorder: string;
  pillBg: string;
  pillText: string;
  pillHoverBg: string;
  skeleton: string;
  elevationSm: string;
  elevationMd: string;
  shadow: string;
  dropShadow: string;
}

export const LIGHT_THEME: ThemeTokens = {
  mode: 'light',
  bg: '#e9edf6',
  surface: '#ffffff',
  surfaceAlt: '#f3f5fb',
  surfaceHover: '#dfe4f1',
  border: '#d3d9e8',
  borderSubtle: '#e6eaf4',
  text: '#1b1d3f',
  textSecondary: '#33365c',
  // >= 4.5:1 on both #ffffff and #eef2f7
  textMuted: '#555a75',
  // >= 4.5:1 on #ffffff (~5.4:1) and #eef2f7 (~4.8:1)
  textSubtle: '#5b6079',
  accent: '#2f55e0',
  accentHover: '#1f3cab',
  accentSoft: '#e8edff',
  accentBorder: '#c3cffa',
  accentText: '#2747c4',
  focusRing: 'rgba(47, 85, 224, 0.45)',
  bookmarkActive: '#7a5200',
  bookmarkBg: '#ffe7ab',
  success: '#0a6b49',
  successBg: '#dff3ea',
  successBorder: '#b4dfcc',
  warning: '#b45309',
  warningBg: '#fef3c7',
  warningBorder: '#fde68a',
  info: '#1d4ed8',
  infoBg: '#eff6ff',
  infoBorder: '#bfdbfe',
  mastered: '#6d28d9',
  masteredBg: '#f3e8ff',
  masteredBorder: '#ddd6fe',
  danger: '#b9331b',
  dangerBg: '#ffe6df',
  dangerBorder: '#f6c3b6',
  pillBg: '#f3f5fb',
  pillText: '#33365c',
  pillHoverBg: '#dfe4f1',
  skeleton: '#e6eaf4',
  elevationSm: '0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 1px rgba(15, 23, 42, 0.03)',
  elevationMd: '0 4px 12px rgba(15, 23, 42, 0.07), 0 1px 3px rgba(15, 23, 42, 0.04)',
  shadow: '0 18px 44px rgba(15, 23, 42, 0.16), 0 4px 14px rgba(15, 23, 42, 0.08)',
  dropShadow:
    'drop-shadow(0 12px 28px rgba(15, 23, 42, 0.18)) drop-shadow(0 2px 6px rgba(15, 23, 42, 0.08))',
};

export const DARK_THEME: ThemeTokens = {
  mode: 'dark',
  bg: '#14152b',
  surface: '#1f2140',
  surfaceAlt: '#2a2d50',
  surfaceHover: '#373b63',
  border: '#3a3e66',
  borderSubtle: '#2f3257',
  text: '#f5f6ff',
  textSecondary: '#d6d9ee',
  // >= 4.5:1 on #111827 (~7.5:1) and #1a2333 (~6.2:1)
  textMuted: '#b3b8d6',
  // >= 4.5:1 on #111827 (~6.1:1) and #1a2333 (~5.0:1)
  textSubtle: '#a9aecb',
  accent: '#5b7bea',
  accentHover: '#8aa1f3',
  accentSoft: 'rgba(91, 123, 234, 0.2)',
  accentBorder: 'rgba(138, 161, 243, 0.4)',
  accentText: '#aebdf9',
  focusRing: 'rgba(96, 165, 250, 0.55)',
  bookmarkActive: '#ffc233',
  bookmarkBg: 'rgba(255, 194, 51, 0.18)',
  success: '#4ade80',
  successBg: 'rgba(74, 222, 128, 0.14)',
  successBorder: 'rgba(74, 222, 128, 0.3)',
  warning: '#fbbf24',
  warningBg: 'rgba(251, 191, 36, 0.14)',
  warningBorder: 'rgba(251, 191, 36, 0.3)',
  info: '#93c5fd',
  infoBg: 'rgba(59, 130, 246, 0.16)',
  infoBorder: 'rgba(96, 165, 250, 0.35)',
  mastered: '#c4b5fd',
  masteredBg: 'rgba(139, 92, 246, 0.18)',
  masteredBorder: 'rgba(167, 139, 250, 0.36)',
  danger: '#f87171',
  dangerBg: 'rgba(248, 113, 113, 0.14)',
  dangerBorder: 'rgba(248, 113, 113, 0.32)',
  pillBg: '#2a2d50',
  pillText: '#d6d9ee',
  pillHoverBg: '#373b63',
  skeleton: '#2f3257',
  elevationSm: '0 1px 3px rgba(0, 0, 0, 0.35)',
  elevationMd: '0 6px 16px rgba(0, 0, 0, 0.42), 0 1px 3px rgba(0, 0, 0, 0.25)',
  shadow: '0 22px 50px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(0, 0, 0, 0.35)',
  dropShadow:
    'drop-shadow(0 16px 32px rgba(0, 0, 0, 0.55)) drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35))',
};

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function getThemeTokens(mode: ThemeMode): ThemeTokens {
  return resolveTheme(mode) === 'dark' ? DARK_THEME : LIGHT_THEME;
}
