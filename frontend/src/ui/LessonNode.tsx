// LessonNode (T222; bundle.css `.so-node`): one lesson on the course path, a `size-node` circle.
// Completed = `celebrate` with a check; current = `primary` with a ring; available = `surface`;
// locked = `surface-sunken` with a lock. The shape and icon carry the state as well as colour
// (FR-031), and the label says it in words. An optional badge under the caption (an icon beside
// short words, e.g. "Not downloaded") marks a completed lesson whose download was deleted.
import { Pressable, StyleSheet, View } from 'react-native';
import { edge, NODE_EDGE } from './edge.ts';
import { Icon, type IconName } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type ColorToken, type Theme } from './theme.tsx';

export type NodeState = 'completed' | 'current' | 'available' | 'locked';

const LOOK: Record<
  NodeState,
  { bg: ColorToken; fg: ColorToken; edge?: ColorToken; icon: IconName }
> = {
  completed: { bg: 'celebrate', fg: 'onCelebrate', edge: 'celebrateEdge', icon: 'check' },
  current: { bg: 'primary', fg: 'onPrimary', edge: 'primaryPressed', icon: 'play' },
  available: { bg: 'surface', fg: 'text', edge: 'tileEdge', icon: 'play' },
  locked: { bg: 'surfaceSunken', fg: 'textMuted', icon: 'lock' },
};

export function LessonNode({
  state,
  caption,
  accessibilityLabel,
  onPress,
  disabled,
  testID,
  badge,
  icon,
  large,
}: {
  state: NodeState;
  /** In place of the play icon while open: the review node's rotate icon, the section review
   * node's layers icon (T276; README "Review node"). */
  icon?: IconName;
  /** The section review node is 72px, the size of a node with its ring. */
  large?: boolean;
  /** Shown under the node, e.g. "Lesson 2". */
  caption: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled: boolean;
  testID: string;
  /** A small pill under the caption. Its words are in `accessibilityLabel` too, so it is hidden
   * from screen readers. */
  badge?: { icon: IconName; label: string };
}) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const look = LOOK[state];
  return (
    <View style={styles.wrap}>
      <View style={[styles.ring, state === 'current' && { borderColor: c.primary }]}>
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onPress}
          style={({ pressed }) => [
            styles.node,
            large && styles.large,
            { backgroundColor: c[look.bg] },
            state === 'available' && { borderWidth: 2, borderColor: c.borderStrong },
            edge(look.edge && c[look.edge], pressed, NODE_EDGE),
          ]}
        >
          <Icon name={icon && look.icon === 'play' ? icon : look.icon} size={28} color={look.fg} />
        </Pressable>
      </View>
      <Text
        variant="label"
        color="textMuted"
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {caption}
      </Text>
      {badge ? (
        <View
          testID={`${testID}-badge`}
          style={styles.badge}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <Icon name={badge.icon} size={14} color="textMuted" />
          <Text variant="label" color="textMuted">
            {badge.label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', gap: t.space[2] },
    // The current node's double ring (bundle.css: a `bg` gap, then a `primary` ring).
    ring: {
      padding: t.space[1],
      borderRadius: t.radius.pill,
      borderWidth: 3,
      borderColor: 'transparent',
    },
    // bundle.css `.so-node__badge`: `surface-sunken` pill, `label` text in `text-muted`.
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[1],
      paddingHorizontal: t.space[2],
      paddingVertical: 2,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.surfaceSunken,
    },
    node: {
      width: t.size.node,
      height: t.size.node,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    large: { width: t.size.node + 8, height: t.size.node + 8 },
  });
