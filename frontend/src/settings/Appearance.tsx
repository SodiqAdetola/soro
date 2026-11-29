// The Appearance setting (T218; spec FR-075; docs/design/screens.md 7). The learner picks
// System, Light or Dark. The choice is stored on the device under `theme` (data-model.md
// `settings`), applies at once without a restart, and syncs with the other learner settings
// (T101). ThemePreferenceLoader restores it once the database is open; until then the app
// follows the device.
import { useEffect } from 'react';
import { useDb } from '../db/context.tsx';
import { useT } from '../i18n/index.ts';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { SettingsContent, SettingsGroup } from '../ui/SettingsGroup.tsx';
import {
  THEME_PREFERENCES,
  THEME_SETTING_KEY,
  parsePreference,
  useThemePreference,
  type ThemePreference,
} from '../ui/theme.tsx';
import type { SettingsSection, SettingsSectionProps } from './registry.ts';
import { onSettingsPulled } from '../sync/client.ts';
import { getSetting, setSetting } from './store.ts';

/** Restores the stored theme preference, and applies one pulled from another device (T101).
 * Mount it once, inside the database provider. */
export function ThemePreferenceLoader() {
  const db = useDb();
  const { setPreference } = useThemePreference();
  useEffect(() => {
    let live = true;
    const load = () =>
      void getSetting<string>(db, THEME_SETTING_KEY, 'system')
        .then((v) => live && setPreference(parsePreference(v)))
        .catch(() => {});
    load();
    const off = onSettingsPulled((keys) => keys.includes(THEME_SETTING_KEY) && load());
    return () => {
      live = false;
      off();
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

function AppearanceSettings({ title, testID }: SettingsSectionProps) {
  return (
    <SettingsGroup title={title} testID={testID}>
      <SettingsContent>
        <Appearance />
      </SettingsContent>
    </SettingsGroup>
  );
}

export const APPEARANCE_SECTION: SettingsSection = {
  id: 'appearance',
  order: 10,
  titleKey: 'settings.appearance.title',
  Component: AppearanceSettings,
};
