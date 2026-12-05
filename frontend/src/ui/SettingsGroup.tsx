// SettingsGroup (T228; docs/design/README.md "Navigation", bundle.css `.so-group`,
// `.so-row-item`, `.so-callout`): a titled section of the settings and account screens. The title
// is `label` in `text-muted`; the card is `surface` (`radius-l`, a `border` hairline) with a
// hairline between its items, never after the last. Items are:
// - `SettingsRow`: a row at least 64 pt tall with a label and an optional subtitle. A row that
//   opens a pushed screen (`onPress`) is one button with a chevron at the end. A row with an
//   `accessory` (a switch) leaves the accessory to carry the label for screen readers.
// - `SettingsCallout`: a call to action on `surface` (title, body, buttons, the primary one a
//   `primary` Button). Calls to action in settings never use `brand-field` (README "Colour").
// - `SettingsContent`: any other control (the Appearance segmented control), padded like a row.
import { Children, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function SettingsGroup({
  title,
  children,
  testID,
}: {
  title?: string;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group} testID={testID}>
      {title ? (
        <Text variant="label" color="textMuted" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
      <View style={styles.card} testID="settings-group-card">
        {items.map((item, i) => (
          <View
            key={item.key ?? i}
            testID="settings-group-cell"
            style={i < items.length - 1 ? styles.divided : undefined}
          >
            {item}
          </View>
        ))}
      </View>
    </View>
  );
}

export function SettingsRow({
  label,
  sub,
  onPress,
  accessory,
  testID,
}: {
  label: string;
  sub?: string;
  /** Opens a pushed screen: the row becomes a button with a chevron. */
  onPress?: () => void;
  /** A control at the end, such as a switch, labelled with `label` itself. */
  accessory?: ReactNode;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const hideText = !!accessory && !onPress;
  const text = (
    <View
      style={styles.main}
      importantForAccessibility={hideText ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={hideText}
    >
      <Text>{label}</Text>
      {sub ? (
        <Text variant="bodyS" color="textMuted">
          {sub}
        </Text>
      ) : null}
    </View>
  );
  if (onPress)
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={sub ? `${label}, ${sub}` : label}
        onPress={onPress}
        style={styles.row}
      >
        {text}
        {accessory}
        <Icon name="forward" color="textMuted" testID="settings-row-chevron" />
      </Pressable>
    );
  return (
    <View testID={testID} style={styles.row}>
      {text}
      {accessory}
    </View>
  );
}

export function SettingsCallout({
  title,
  body,
  children,
  testID,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.callout} testID={testID}>
      <View accessible>
        <Text variant="bodyStrong" accessibilityRole="header">
          {title}
        </Text>
        {body ? (
          <Text variant="bodyS" color="textMuted">
            {body}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function SettingsContent({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.content} testID={testID}>
      {children}
    </View>
  );
}

/** bundle.css `.so-row-item { min-height: 64px }`. */
const ROW_MIN_HEIGHT = 64;

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    group: { gap: t.space[2] },
    title: { paddingHorizontal: t.space[1] },
    card: {
      backgroundColor: t.color.surface,
      borderRadius: t.radius.l,
      borderWidth: 1,
      borderColor: t.color.border,
      overflow: 'hidden',
    },
    divided: { borderBottomWidth: 1, borderBottomColor: t.color.border },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      minHeight: ROW_MIN_HEIGHT,
      paddingVertical: t.space[2],
      paddingHorizontal: t.space[4],
    },
    main: { flex: 1 },
    callout: { padding: t.space[4], gap: t.space[3] },
    content: { padding: t.space[4], gap: t.space[3] },
  });
