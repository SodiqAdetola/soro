// WordTile (T221; bundle.css `.so-tile`): a word-bank tile in a target style. `selected` marks
// the most recently placed tile. A used tile leaves a same-size ghost (WordTileGhost) so the
// bank does not reflow. An `audible` tile (T239; FR-080) shows a small speaker icon after its
// word: the same tap that places or removes it plays its clip, so there is no separate control.
// The icon is hidden from screen readers, which hear the label and action as before.
import { Pressable, StyleSheet, View } from 'react-native';
import { edge } from './edge.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export function WordTile({
  word,
  label,
  languageTag,
  selected,
  disabled,
  audible,
  onPress,
  testID,
}: {
  word: string;
  /** What a screen reader says, e.g. "Add ọmọ". */
  label: string;
  languageTag: string;
  selected?: boolean;
  disabled: boolean;
  /** The tile has a clip, played by the tap (shows the speaker icon). */
  audible?: boolean;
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
      {audible ? (
        <View
          testID={`${testID}-audio`}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={styles.audio}
        >
          <Icon name="audio" size={16} color={selected ? 'onPrimarySubtle' : 'textMuted'} />
        </View>
      ) : null}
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
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: t.radius.m,
      borderWidth: 2,
    },
    audio: { marginStart: t.space[1] },
    hidden: { opacity: 0 },
  });
