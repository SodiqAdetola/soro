// WordHint (T240; docs/design/README.md "WordHint", bundle.css `.so-hint`; FR-081): the meaning
// of a tapped target-language word, in a small `surface` card under the sentence with a pointer
// towards the word. It is dismissed with its close control, by tapping another word, or by
// tapping anywhere else in the exercise. The meaning is base-language text, set in `body`.
import { StyleSheet, View } from 'react-native';
import { IconButton } from './IconButton.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function WordHint({
  meaning,
  languageTag,
  pointerAt,
  closeLabel,
  onClose,
  testID,
}: {
  meaning: string;
  /** The meaning's screen-reader language (the base language). */
  languageTag: string;
  /** The x offset of the word's centre within the sentence, for the pointer. */
  pointerAt: number;
  closeLabel: string;
  onClose: () => void;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const start = Math.max(0, pointerAt - 24);
  return (
    <View style={[styles.wrap, { marginStart: start }]} testID={testID}>
      <View style={styles.pointer} />
      <View style={styles.card}>
        <Text variant="body" accessibilityLanguage={languageTag} style={styles.meaning}>
          {meaning}
        </Text>
        <IconButton icon="close" accessibilityLabel={closeLabel} onPress={onClose} />
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: { alignSelf: 'flex-start', maxWidth: '100%', paddingTop: 5 },
    pointer: {
      position: 'absolute',
      top: 0,
      start: t.space[4],
      width: 10,
      height: 10,
      transform: [{ rotate: '45deg' }],
      backgroundColor: t.color.surface,
      borderColor: t.color.border,
      borderTopWidth: t.shadow.raised ? 0 : 1,
      borderLeftWidth: t.shadow.raised ? 0 : 1,
      zIndex: 1,
    },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      paddingStart: t.space[3],
      paddingVertical: t.space[1],
      borderRadius: t.radius.m,
      backgroundColor: t.color.surface,
      borderColor: t.color.border,
      borderWidth: t.shadow.raised ? 0 : 1,
      boxShadow: t.shadow.raised ?? undefined,
    },
    meaning: { flexShrink: 1 },
  });
