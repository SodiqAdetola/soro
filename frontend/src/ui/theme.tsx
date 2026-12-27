// The app's theme (T217; spec FR-075; research A21; constitution Principle X). Values come only
// from theme.generated.ts, which `pnpm soro theme generate` builds from docs/design/tokens.json
// (semantic tokens only). Screens and components read them through useTheme(), and build their
// styles inside the component (useStyles), so a theme change restyles in place without
// remounting anything or losing lesson state (SC-028).
import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme, type ColorSchemeName } from 'react-native';
import {
  colors,
  motion,
  radius,
  shadows,
  size,
  space,
  themeIds,
  typography,
  type ColorSet,
  type ThemeId,
} from './theme.generated.ts';

export type { ColorToken, ThemeId, TypographyToken } from './theme.generated.ts';

/** The learner's choice (device `settings` key `theme`, data-model.md). */
export type ThemePreference = 'system' | ThemeId;
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', ...themeIds];
export const THEME_SETTING_KEY = 'theme';

export type Theme = {
  scheme: ThemeId;
  color: ColorSet;
  /** CSS box-shadow strings for React Native's `boxShadow`; undefined where the theme has none. */
  shadow: { raised: string | undefined };
  type: typeof typography;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
  motion: typeof motion;
};

const THEMES = Object.fromEntries(
  themeIds.map((id) => [
    id,
    {
      scheme: id,
      color: colors[id],
      shadow: { raised: shadows[id].raised ?? undefined },
      type: typography,
      space,
      radius,
      size,
      motion,
    } satisfies Theme,
  ]),
) as Record<ThemeId, Theme>;

/** Anything stored that is not a known preference reads as `system`. */
export function parsePreference(value: unknown): ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference)
    ? (value as ThemePreference)
    : 'system';
}

/** The theme to show: the learner's override, or the device's scheme (light if it has none). */
export function resolveScheme(
  preference: ThemePreference,
  device: ColorSchemeName | null | undefined,
): ThemeId {
  if (preference !== 'system') return preference;
  return device === 'dark' ? 'dark' : 'light';
}

type PreferenceState = {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
};

const ThemeContext = createContext<Theme>(THEMES.light);
const PreferenceContext = createContext<PreferenceState>({
  preference: 'system',
  setPreference: () => {},
});

export function ThemeProvider({
  children,
  initialPreference = 'system',
}: {
  children: ReactNode;
  initialPreference?: ThemePreference;
}) {
  const device = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>(initialPreference);
  const theme = THEMES[resolveScheme(preference, device)];
  const pref = useMemo(() => ({ preference, setPreference }), [preference]);
  return (
    <PreferenceContext.Provider value={pref}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </PreferenceContext.Provider>
  );
}

export const useTheme = (): Theme => useContext(ThemeContext);
export const useThemePreference = (): PreferenceState => useContext(PreferenceContext);

/** Styles built from the theme, rebuilt only when the theme changes. Define `factory` at module
 * level so its identity is stable. */
export function useStyles<T>(factory: (theme: Theme) => T): T {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}

/** Status-bar text that stays readable on `bg` in the resolved theme. */
export function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}
