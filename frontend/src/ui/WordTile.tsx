// WordTile (T221; bundle.css `.so-tile`): a word-bank tile in a target style. `selected` marks
// the most recently placed tile. A used tile leaves a same-size ghost (WordTileGhost) so the
// bank does not reflow.
import { Pressable, StyleSheet, View } from 'react-native';
import { edge } from './edge.ts';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export function WordTile({
  word,
  label,
  languageTag,
  selected,
  disabled,
  onPress,
  testID,
}: {
  word: string;
  /** What a screen reader says, e.g. "Add ọmọ". */
  label: string;
  languageTag: string;
  selected?: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityLanguage={languageTag}
      accessibilityState={{ disabled, selected: !!selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        selected
          ? { backgroundColor: c.primarySubtle, borderColor: c.primary }
          : { backgroundColor: c.surface, borderColor: c.borderStrong },
        edge(selected ? c.primary : c.tileEdge, pressed),
      ]}
    >
      <Text
        variant="targetTile"
        color={selected ? 'onPrimarySubtle' : 'text'}
        accessibilityLanguage={languageTag}
      >
        {word}
      </Text>
    </Pressable>
  );
}

/** The space a used tile leaves behind: same size, no text, hidden from screen readers. */
export function WordTileGhost({ word }: { word: string }) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.tile, { backgroundColor: c.surfaceSunken, borderColor: c.surfaceSunken }]}
    >
      <Text variant="targetTile" style={styles.hidden}>
        {word}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    tile: {
      minHeight: t.size.touch,
      minWidth: t.size.touch,
      paddingHorizontal: t.space[4],
      paddingVertical: t.space[2],
      justifyContent: 'center',
      borderRadius: t.radius.m,
      borderWidth: 2,
    },
    hidden: { opacity: 0 },
  });
