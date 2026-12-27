// A labelled on/off setting backed by the `settings` table, as a row of a SettingsGroup (T230;
// screens.md 7). The switch carries the label for screen readers; the row's text is not read
// twice. Shared by the settings sections.
import { useEffect, useState } from 'react';
import { Switch } from 'react-native';
import { useDb } from '../db/context.tsx';
import { SettingsRow } from '../ui/SettingsGroup.tsx';
import { useTheme } from '../ui/theme.tsx';
import { getSetting, setSetting } from './store.ts';

export function SettingsToggle({
  settingKey,
  label,
  sub,
  defaultValue,
}: {
  settingKey: string;
  label: string;
  sub?: string;
  defaultValue: boolean;
}) {
  const db = useDb();
  const { color: c } = useTheme();
  const [value, setValue] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    void getSetting(db, settingKey, defaultValue).then((v) => live && setValue(v));
    return () => {
      live = false;
    };
  }, [db, settingKey, defaultValue]);

  const onChange = async (next: boolean) => {
    setValue(next);
    await setSetting(db, settingKey, next);
  };

  return (
    <SettingsRow
      label={label}
      {...(sub ? { sub } : {})}
      accessory={
        <Switch
          accessibilityRole="switch"
          accessibilityLabel={sub ? `${label}, ${sub}` : label}
          accessibilityState={{ checked: !!value }}
          value={!!value}
          disabled={value === null}
          onValueChange={onChange}
          trackColor={{ true: c.primary, false: c.borderStrong }}
          thumbColor={c.surface}
          ios_backgroundColor={c.borderStrong}
        />
      }
    />
  );
}
