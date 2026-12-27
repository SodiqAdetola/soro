// The theme switch (contracts/console-ui.md "Interaction"; added 2026-12-27): Light, Dark or
// System, which follows the operating system. The choice is this browser's alone, kept in
// localStorage (`soro.console.theme`); without storage (a private window, blocked site data) the
// console follows the system and the choice lasts until the tab closes.
import { Text } from '@soro/frontend/ui';
import {
  useStyles,
  useThemePreference,
  type Theme,
  type ThemePreference,
} from '@soro/frontend/theme';
import { Pressable, StyleSheet, View } from 'react-native';
import { useEffect } from 'react';
import { useConsoleT } from '../i18n/index.ts';
import { fonts } from './controls.tsx';
import { hover } from './hover.ts';

const KEY = 'soro.console.theme';
const CHOICES: ThemePreference[] = ['light', 'dark', 'system'];

export function readThemeChoice(): ThemePreference {
  try {
    const v = window.localStorage.getItem(KEY);
    return CHOICES.includes(v as ThemePreference) ? (v as ThemePreference) : 'system';
  } catch {
    return 'system';
  }
}

function storeThemeChoice(p: ThemePreference) {
  try {
    window.localStorage.setItem(KEY, p);
  } catch {
    // No storage: the choice holds for this tab only.
  }
}

/** Applies the remembered choice once the page is running (the static page renders System). */
export function ThemeMemory() {
  const { setPreference } = useThemePreference();
  useEffect(() => setPreference(readThemeChoice()), [setPreference]);
  return null;
}

export function ThemeChoice() {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const { preference, setPreference } = useThemePreference();
  return (
    <View
      role="radiogroup"
      aria-label={t('console.theme.label')}
      style={styles.track}
      testID="theme-choice"
    >
      {CHOICES.map((key) => {
        const on = preference === key;
        return (
          <Pressable
            key={key}
            role="radio"
            aria-checked={on}
            aria-label={t(`console.theme.${key}`)}
            onPress={() => {
              setPreference(key);
              storeThemeChoice(key);
            }}
            style={[styles.option, on && styles.on]}
            {...hover('quiet')}
          >
            <Text style={[styles.text, on && styles.textOn]} color={on ? 'text' : 'textMuted'}>
              {t(`console.theme.${key}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    track: {
      flexDirection: 'row',
      padding: 3,
      gap: 2,
      borderRadius: t.radius.m,
      backgroundColor: t.color.surfaceSunken,
    },
    option: {
      flex: 1,
      minHeight: 32,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: t.space[2],
      borderRadius: t.radius.m - 3,
    },
    on: {
      backgroundColor: t.color.surface,
      ...(t.shadow.raised
        ? { boxShadow: t.shadow.raised }
        : { borderWidth: 1, borderColor: t.color.borderStrong }),
    },
    text: { fontFamily: f.medium, fontSize: 13, lineHeight: 18 },
    textOn: { fontFamily: f.semibold },
  });
};
