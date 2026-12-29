// SegmentedControl (T218; docs/design/screens.md "Settings: Appearance"): a single choice among
// a few options, as a radio group. The track is `surface-sunken`; the chosen segment is `surface`
// with the raised shadow (light theme), a check icon and its checked state (not colour alone).
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export type Segment<K extends string> = {
  key: K;
  label: string;
  /** Spoken instead of `label`, when that is a symbol or a number such as "0.9×". */
  accessibilityLabel?: string;
};

export function SegmentedControl<K extends string>({
  segments,
  value,
  onChange,
  accessibilityLabel,
  disabled,
  testID,
}: {
  segments: readonly Segment<K>[];
  value: K | undefined;
  onChange: (key: K) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
}) {
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={styles.track}
    >
      {segments.map((s) => {
        const on = s.key === value;
        return (
          <Pressable
            key={s.key}
            testID={testID ? `${testID}-${s.key}` : undefined}
            accessibilityRole="radio"
            accessibilityLabel={s.accessibilityLabel ?? s.label}
            accessibilityState={{ checked: on, disabled: !!disabled }}
            disabled={disabled}
            onPress={() => onChange(s.key)}
            style={[
              styles.segment,
              on && { backgroundColor: theme.color.surface, boxShadow: theme.shadow.raised },
            ]}
          >
            {on && <Icon name="check" size={16} color="text" />}
            <Text variant="bodyStrong" color={on ? 'text' : 'textMuted'}>
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    track: {
      flexDirection: 'row',
      padding: t.space[1],
      gap: t.space[1],
      borderRadius: t.radius.m,
      backgroundColor: t.color.surfaceSunken,
    },
    segment: {
      flex: 1,
      minHeight: t.size.touch - t.space[2],
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: t.space[1],
      paddingHorizontal: t.space[2],
      borderRadius: t.radius.m - t.space[1],
    },
  });
