// IconButton (T221; bundle.css `.so-close`): a `size-touch` square with one icon and a spoken
// label, for header actions such as closing a lesson. The label is required: the icon is hidden
// from screen readers.
import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import { Icon, type IconName } from './Icon.tsx';
import { useStyles, type ColorToken, type Theme } from './theme.tsx';

export function IconButton({
  icon,
  accessibilityLabel,
  color = 'textMuted',
  ...rest
}: Omit<PressableProps, 'children' | 'accessibilityRole'> & {
  icon: IconName;
  accessibilityLabel: string;
  color?: ColorToken;
}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      {...rest}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={styles.button}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    button: {
      width: t.size.touch,
      height: t.size.touch,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: t.radius.pill,
    },
  });
