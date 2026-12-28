// SpeakerButton (T108; bundle.css `.so-speaker`, `.so-speaker--slow`; screens.md 4): plays a clip.
// Normal is a `primary` `size-touch` square with the speaker icon; slow is a `surface` square
// with a `border-strong` outline whose face shows the rate ("0.65×") in `link`. Both have the
// solid bottom edge. The spoken label is required, because the face is an icon or a number.
import { Pressable, StyleSheet } from 'react-native';
import { edge } from './edge.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export function SpeakerButton({
  slow,
  face,
  accessibilityLabel,
  disabled,
  onPress,
  testID,
}: {
  slow?: boolean;
  /** The text on the slow button's face, e.g. "0.65×". */
  face?: string;
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        slow
          ? { backgroundColor: c.surface, borderColor: c.borderStrong }
          : { backgroundColor: c.primary, borderColor: c.primary },
        edge(slow ? c.tileEdge : c.primaryPressed, pressed),
      ]}
    >
      {slow ? (
        <Text variant="bodyStrong" color="link">
          {face}
        </Text>
      ) : (
        <Icon name="audio" color="onPrimary" />
      )}
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    button: {
      minWidth: t.size.touch,
      minHeight: t.size.touch,
      paddingHorizontal: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
