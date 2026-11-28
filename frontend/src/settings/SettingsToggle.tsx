// A labelled on/off setting backed by the `settings` table. Shared by the settings sections.
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useDb } from '../db/context.tsx';
import { Text } from '../ui/Text.tsx';
import { color, minTouchTarget, space } from '../ui/tokens.ts';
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
        trackColor={{ true: color.primary, false: color.border }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: minTouchTarget,
    gap: space.md,
  },
  label: { flexShrink: 1 },
});
