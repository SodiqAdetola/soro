// The Appearance setting (T218; spec FR-075; docs/design/screens.md 7). The learner picks
// System, Light or Dark. The choice is stored on the device under `theme` (data-model.md
// `settings`), applies at once without a restart, and syncs with the other learner settings
// (T101). ThemePreferenceLoader restores it once the database is open; until then the app
// follows the device.
import { useEffect } from 'react';
import { useDb } from '../db/context.tsx';
import { useT } from '../i18n/index.ts';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import {
  THEME_PREFERENCES,
  THEME_SETTING_KEY,
  parsePreference,
  useThemePreference,
  type ThemePreference,
} from '../ui/theme.tsx';
import type { SettingsSection } from './registry.ts';
import { getSetting, setSetting } from './store.ts';

/** Restores the stored theme preference. Mount it once, inside the database provider. */
export function ThemePreferenceLoader() {
  const db = useDb();
  const { setPreference } = useThemePreference();
  useEffect(() => {
    let live = true;
    void getSetting<string>(db, THEME_SETTING_KEY, 'system')
      .then((v) => live && setPreference(parsePreference(v)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [db, setPreference]);
  return null;
}

export function Appearance() {
  const t = useT();
  const db = useDb();
  const { preference, setPreference } = useThemePreference();
  const labels: Record<ThemePreference, string> = {
    system: t('settings.appearance.system'),
    light: t('settings.appearance.light'),
    dark: t('settings.appearance.dark'),
  };
  const choose = (p: ThemePreference) => {
    setPreference(p);
    void setSetting(db, THEME_SETTING_KEY, p);
  };
  return (
    <SegmentedControl
      testID="appearance"
      accessibilityLabel={t('settings.appearance.theme')}
      segments={THEME_PREFERENCES.map((key) => ({ key, label: labels[key] }))}
      value={preference}
      onChange={choose}
    />
  );
}

export const APPEARANCE_SECTION: SettingsSection = {
  id: 'appearance',
  order: 10,
  titleKey: 'settings.appearance.title',
  Component: Appearance,
};
