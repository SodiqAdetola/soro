// A labelled on/off setting backed by the `settings` table. Shared by the settings sections.
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useDb } from '../db/context.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../ui/theme.tsx';
import { getSetting, setSetting } from './store.ts';

export function SettingsToggle({
  settingKey,
  label,
  defaultValue,
}: {
  settingKey: string;
  label: string;
  defaultValue: boolean;
}) {
  const db = useDb();
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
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
    <View style={styles.row}>
      <Text style={styles.label} importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <Switch
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: !!value }}
        value={!!value}
        disabled={value === null}
        onValueChange={onChange}
        trackColor={{ true: c.primary, false: c.borderStrong }}
        thumbColor={c.surface}
        ios_backgroundColor={c.borderStrong}
      />
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: t.size.touch,
      gap: t.space[3],
    },
    label: { flexShrink: 1 },
  });
