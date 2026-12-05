// TabBar (T228; docs/design/README.md "Navigation", bundle.css `.so-tabbar`, `.so-tab`): the
// bottom bar of the top-level screens (Learn and Settings), never shown on pushed screens or in a
// lesson. It sits on `surface` with a `border` hairline above it, runs under the home indicator
// and pads its content by the inset. The active tab is a `primary-subtle` pill with
// `on-primary-subtle` icon and label; the others are `text-muted`. Every tab has an icon and a
// label, and says whether it is selected. Labels use `caption` (12 pt): bundle.css sets them at
// weight 600, which no type token has at that size.
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from './Icon.tsx';
import { useBottomInset } from './Screen.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export type Tab = { key: string; label: string; icon: IconName };

export function TabBar({
  tabs,
  active,
  onSelect,
  testID = 'tab-bar',
}: {
  tabs: readonly Tab[];
  active: string;
  onSelect: (key: string) => void;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const inset = useBottomInset();
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[styles.bar, { paddingBottom: styles.bar.paddingTop + inset }]}
    >
      {tabs.map(({ key, label, icon }) => {
        const selected = key === active;
        const fg = selected ? 'onPrimarySubtle' : 'textMuted';
        return (
          <Pressable
            key={key}
            testID={`tab-${key}`}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(key)}
            style={[styles.tab, selected ? styles.active : styles.inactive]}
          >
            <Icon name={icon} color={fg} testID={`tab-${key}-icon`} />
            <Text variant="caption" color={fg} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      gap: t.space[2],
      paddingTop: t.space[2],
      paddingHorizontal: t.space[6],
      backgroundColor: t.color.surface,
      borderTopWidth: 1,
      borderTopColor: t.color.border,
    },
    tab: {
      flex: 1,
      minHeight: t.size.touch,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      borderRadius: t.radius.m,
    },
    active: { backgroundColor: t.color.primarySubtle },
    inactive: { backgroundColor: 'transparent' },
  });
