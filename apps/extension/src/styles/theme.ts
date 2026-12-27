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
  bg: '#f4f6fa',
  surface: '#ffffff',
  surfaceAlt: '#eef2f7',
  surfaceHover: '#e2e8f0',
  border: '#dde3ec',
  borderSubtle: '#eef2f7',
  text: '#0f172a',
  textSecondary: '#334155',
  // >= 4.5:1 on both #ffffff and #eef2f7
  textMuted: '#475569',
  // >= 4.5:1 on #ffffff (~5.4:1) and #eef2f7 (~4.8:1)
  textSubtle: '#5b6778',
  accent: '#2563eb',
  accentHover: '#1d4ed8',
  accentSoft: '#eff6ff',
  accentBorder: '#bfdbfe',
  accentText: '#1d4ed8',
  focusRing: 'rgba(37, 99, 235, 0.45)',
  bookmarkActive: '#b45309',
  bookmarkBg: '#fef3c7',
  success: '#15803d',
  successBg: '#dcfce7',
  successBorder: '#bbf7d0',
  warning: '#b45309',
  warningBg: '#fef3c7',
  warningBorder: '#fde68a',
  info: '#1d4ed8',
  infoBg: '#eff6ff',
  infoBorder: '#bfdbfe',
  mastered: '#6d28d9',
  masteredBg: '#f3e8ff',
  masteredBorder: '#ddd6fe',
  danger: '#b91c1c',
  dangerBg: '#fef2f2',
  dangerBorder: '#fecaca',
  pillBg: '#eef2f7',
  pillText: '#334155',
  pillHoverBg: '#e2e8f0',
  skeleton: '#e2e8f0',
  elevationSm: '0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 1px rgba(15, 23, 42, 0.03)',
  elevationMd: '0 4px 12px rgba(15, 23, 42, 0.07), 0 1px 3px rgba(15, 23, 42, 0.04)',
  shadow: '0 18px 44px rgba(15, 23, 42, 0.16), 0 4px 14px rgba(15, 23, 42, 0.08)',
  dropShadow: 'drop-shadow(0 12px 28px rgba(15, 23, 42, 0.18)) drop-shadow(0 2px 6px rgba(15, 23, 42, 0.08))',
};

export const DARK_THEME: ThemeTokens = {
  mode: 'dark',
  bg: '#0b1120',
  surface: '#111827',
  surfaceAlt: '#1a2333',
  surfaceHover: '#283548',
  border: '#263244',
  borderSubtle: '#1a2333',
  text: '#f8fafc',
  textSecondary: '#cbd5e1',
  // >= 4.5:1 on #111827 (~7.5:1) and #1a2333 (~6.2:1)
  textMuted: '#a3b3c6',
  // >= 4.5:1 on #111827 (~6.1:1) and #1a2333 (~5.0:1)
  textSubtle: '#94a3b8',
  accent: '#3b82f6',
  accentHover: '#60a5fa',
  accentSoft: 'rgba(59, 130, 246, 0.16)',
  accentBorder: 'rgba(96, 165, 250, 0.36)',
  accentText: '#93c5fd',
  focusRing: 'rgba(96, 165, 250, 0.55)',
  bookmarkActive: '#fbbf24',
  bookmarkBg: 'rgba(251, 191, 36, 0.16)',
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
  pillBg: '#1e293b',
  pillText: '#cbd5e1',
  pillHoverBg: '#2e3d52',
  skeleton: '#1e293b',
  elevationSm: '0 1px 3px rgba(0, 0, 0, 0.35)',
  elevationMd: '0 6px 16px rgba(0, 0, 0, 0.42), 0 1px 3px rgba(0, 0, 0, 0.25)',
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

// Align the popup with Studio while leaving the in-page tooltip theme independent.
export function getPopupTokens(mode: ResolvedTheme): ThemeTokens {
  return mode === 'dark'
    ? {
        ...DARK_THEME,
        accent: '#6b4cde',
        accentSoft: '#30275a',
        accentBorder: '#584590',
        accentText: '#c9bcff',
      }
    : {
        ...LIGHT_THEME,
        bg: '#f8f8fd',
        surfaceAlt: '#f3f2fb',
        text: '#211f3c',
        border: '#e5e5f0',
        accent: '#6243d8',
        accentHover: '#4528b6',
        accentSoft: '#f1edff',
        accentBorder: '#dcd4ff',
        accentText: '#5636c9',
      };
}
