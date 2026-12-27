// StatusBadge (T043, T221; FR-031): a state as an icon and words, never colour alone. The icon is
// decorative (hidden from screen readers); the label carries the meaning. Colours follow
// docs/design/README.md: correct teal, incorrect clay red, each on its -subtle ground; completed
// lessons in celebrate. An answer accepted with mark differences is correct (T293; FR-017): the
// check and the correct colours, never the alert. The marked form is a teaching note, not a mistake.
import { StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import { Icon, type IconName } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type ColorToken, type Theme } from './theme.tsx';

export type Status =
  'correct' | 'acceptedWithDifferences' | 'incorrect' | 'locked' | 'unlocked' | 'completed';

export const STATUS_LOOK: Record<
  Status,
  { icon: IconName; fg: ColorToken; bg: ColorToken; label: MessageKey }
> = {
  correct: { icon: 'check', fg: 'correct', bg: 'correctSubtle', label: 'ui.status.correct' },
  acceptedWithDifferences: {
    icon: 'check',
    fg: 'correct',
    bg: 'correctSubtle',
    label: 'ui.status.acceptedWithDifferences',
  },
  incorrect: {
    icon: 'close',
    fg: 'incorrect',
    bg: 'incorrectSubtle',
    label: 'ui.status.incorrect',
  },
  locked: { icon: 'lock', fg: 'textMuted', bg: 'surfaceSunken', label: 'ui.status.locked' },
  unlocked: {
    icon: 'play',
    fg: 'onPrimarySubtle',
    bg: 'primarySubtle',
    label: 'ui.status.unlocked',
  },
  completed: { icon: 'check', fg: 'onCelebrate', bg: 'celebrate', label: 'ui.status.completed' },
};

export function StatusBadge({ status }: { status: Status }) {
  const t = useT();
  const { color } = useTheme();
  const styles = useStyles(makeStyles);
  const look = STATUS_LOOK[status];
  const label = t(look.label);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[styles.badge, { backgroundColor: color[look.bg] }]}
    >
      <Icon name={look.icon} size={16} color={look.fg} />
      <Text color={look.fg} variant="label">
        {label}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: t.space[1],
      paddingHorizontal: t.space[2],
      paddingVertical: t.space[1],
      borderRadius: t.radius.s,
    },
  });
