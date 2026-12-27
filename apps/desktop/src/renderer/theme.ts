import { getTheme, resolveThemeId, type ThemeId, type ThemeMode } from '@gitpulse/core';

const THEME_SWITCH_CLASS = 'theme-switching';

/**
 * Apply a gitmoire-inspired theme to document.documentElement by updating
 * both canonical HSL tokens (--background, --surface, --primary, etc.) and
 * legacy desktop CSS aliases (--bg-canvas, --bg-panel, --accent, etc.).
 */
export function applyDesktopTheme(themeId: ThemeId): void {
  const theme = getTheme(themeId);
  const el = document.documentElement;
  const canDefer = typeof requestAnimationFrame === 'function';

  if (canDefer) el.classList.add(THEME_SWITCH_CLASS);
  try {
    el.classList.toggle('dark', theme.base === 'dark');
    el.classList.toggle('light', theme.base === 'light');
    el.style.colorScheme = theme.base;

    for (const cls of Array.from(el.classList)) {
      if (cls.startsWith('theme-') && cls !== THEME_SWITCH_CLASS) {
        el.classList.remove(cls);
      }
    }
    el.classList.add(`theme-${theme.id}`);

    const { hsl, colors } = theme.tokens;
    const vars: Record<string, string> = {
      '--background': hsl.background,
      '--surface': hsl.surface,
      '--surface-raised': hsl.surfaceRaised,
      '--surface-overlay': hsl.surfaceOverlay,
      '--border-hsl': hsl.border,
      '--border-subtle-hsl': hsl.borderSubtle,
      '--foreground': hsl.foreground,
      '--muted-foreground': hsl.mutedForeground,
      '--faint-foreground': hsl.faintForeground,
      '--primary': hsl.primary,
      '--primary-foreground': hsl.primaryForeground,
      '--success': hsl.success,
      '--warning': hsl.warning,
      '--danger': hsl.danger,
      '--info': hsl.info,
      '--overlay': hsl.overlay,
      '--diff-add-bg': hsl.diffAddBg,
      '--diff-del-bg': hsl.diffDelBg,

      // Semantic aliases used across desktop components
      '--bg-canvas': colors.background,
      '--bg-panel': colors.surface,
      '--bg-elevated': colors.surfaceRaised,
      '--bg-hover': colors.surfaceOverlay,
      '--border': colors.border,
      '--border-subtle': colors.borderSubtle,
      '--text-primary': colors.foreground,
      '--text-secondary': colors.mutedForeground,
      '--text-muted': colors.faintForeground,
      '--accent': colors.primary,
      '--green': colors.success,
      '--amber': colors.warning,
      '--red': colors.danger,
      '--pink': colors.danger,
      '--purple': colors.graphLanes[2] ?? colors.primary,
    };

    colors.graphLanes.forEach((hex, idx) => {
      vars[`--graph-${idx}`] = hex;
    });

    for (const [key, value] of Object.entries(vars)) {
      el.style.setProperty(key, value);
    }
  } finally {
    if (canDefer) {
      void el.offsetHeight;
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove(THEME_SWITCH_CLASS)));
    }
  }
}

export function resolveDesktopTheme(opts: {
  mode?: ThemeMode;
  darkTheme?: ThemeId;
  lightTheme?: ThemeId;
}): ThemeId {
  const systemIsDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return resolveThemeId({
    mode: opts.mode,
    darkTheme: opts.darkTheme,
    lightTheme: opts.lightTheme,
    systemIsDark,
  });
}
