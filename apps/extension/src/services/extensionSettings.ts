import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
  type AccentPreference,
  type DoubleClickMode,
  type ThemeMode,
  type FontSizeOption,
} from '../types/wordType.ts';

export function normalizeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const doubleClickMode: DoubleClickMode =
    raw?.doubleClickMode === 'off' ||
    raw?.doubleClickMode === 'alt' ||
    raw?.doubleClickMode === 'always'
      ? raw.doubleClickMode
      : DEFAULT_SETTINGS.doubleClickMode;

  const theme: ThemeMode =
    raw?.theme === 'auto' || raw?.theme === 'light' || raw?.theme === 'dark'
      ? raw.theme
      : DEFAULT_SETTINGS.theme;

  const preferredAccent: AccentPreference =
    raw?.preferredAccent === 'us' ||
    raw?.preferredAccent === 'uk' ||
    raw?.preferredAccent === 'au' ||
    raw?.preferredAccent === 'any'
      ? raw.preferredAccent
      : (DEFAULT_SETTINGS.preferredAccent ?? 'any');

  const fontSize: FontSizeOption =
    raw?.fontSize === 'sm' || raw?.fontSize === 'md' || raw?.fontSize === 'lg'
      ? raw.fontSize
      : (DEFAULT_SETTINGS.fontSize ?? 'md');

  const showSynonymsCount =
    typeof raw?.showSynonymsCount === 'number' && Number.isFinite(raw.showSynonymsCount)
      ? Math.max(0, Math.min(20, Math.round(raw.showSynonymsCount)))
      : (DEFAULT_SETTINGS.showSynonymsCount ?? 5);

  const dailyReviewGoal =
    typeof raw?.dailyReviewGoal === 'number' && Number.isFinite(raw.dailyReviewGoal)
      ? Math.max(1, Math.min(200, Math.round(raw.dailyReviewGoal)))
      : (DEFAULT_SETTINGS.dailyReviewGoal ?? 10);

  const googleClientId =
    typeof raw?.googleClientId === 'string' && raw.googleClientId.trim().length > 0
      ? raw.googleClientId.trim()
      : undefined;

  return {
    showSelectionButton:
      typeof raw?.showSelectionButton === 'boolean'
        ? raw.showSelectionButton
        : DEFAULT_SETTINGS.showSelectionButton,
    doubleClickMode,
    subtitleModeEnabled:
      typeof raw?.subtitleModeEnabled === 'boolean'
        ? raw.subtitleModeEnabled
        : DEFAULT_SETTINGS.subtitleModeEnabled,
    autoPauseVideo:
      typeof raw?.autoPauseVideo === 'boolean'
        ? raw.autoPauseVideo
        : DEFAULT_SETTINGS.autoPauseVideo,
    theme,
    autoSync:
      typeof raw?.autoSync === 'boolean' ? raw.autoSync : (DEFAULT_SETTINGS.autoSync ?? false),
    preferredAccent,
    ttsFallback:
      typeof raw?.ttsFallback === 'boolean'
        ? raw.ttsFallback
        : (DEFAULT_SETTINGS.ttsFallback ?? true),
    fontSize,
    saveContextSentence:
      typeof raw?.saveContextSentence === 'boolean'
        ? raw.saveContextSentence
        : (DEFAULT_SETTINGS.saveContextSentence ?? true),
    reviewOnLookup: raw?.reviewOnLookup !== false,
    showSynonymsCount,
    compactMode:
      typeof raw?.compactMode === 'boolean'
        ? raw.compactMode
        : (DEFAULT_SETTINGS.compactMode ?? false),
    dailyReviewGoal,
    ...(googleClientId ? { googleClientId } : {}),
    ...(typeof raw?.updatedAt === 'number' ? { updatedAt: raw.updatedAt } : {}),
  };
}
