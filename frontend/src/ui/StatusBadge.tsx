// StatusBadge (T043; FR-031): shows a state as an icon and text, never by colour alone. The icon
// is decorative (hidden from screen readers); the text label carries the meaning.
import { StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import { Text } from './Text.tsx';
import { color, radius, space, type ColorToken } from './tokens.ts';

export type Status =
  'correct' | 'acceptedWithDifferences' | 'incorrect' | 'locked' | 'unlocked' | 'completed';

const LOOK: Record<Status, { icon: string; fg: ColorToken; bg: ColorToken; label: MessageKey }> = {
  correct: { icon: '\u2713', fg: 'success', bg: 'successSurface', label: 'ui.status.correct' },
  acceptedWithDifferences: {
    icon: '!',
    fg: 'warning',
    bg: 'warningSurface',
    label: 'ui.status.acceptedWithDifferences',
  },
  incorrect: { icon: '\u2715', fg: 'danger', bg: 'dangerSurface', label: 'ui.status.incorrect' },
  locked: { icon: '\u25CB', fg: 'textMuted', bg: 'surface', label: 'ui.status.locked' },
  unlocked: { icon: '\u25CF', fg: 'primary', bg: 'surface', label: 'ui.status.unlocked' },
  completed: { icon: '\u2713', fg: 'success', bg: 'successSurface', label: 'ui.status.completed' },
};

export function StatusBadge({ status }: { status: Status }) {
  const t = useT();
  const look = LOOK[status];
  const label = t(look.label);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[styles.badge, { backgroundColor: color[look.bg] }]}
    >
      <Text
        color={look.fg}
        variant="bodyStrong"
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {look.icon}
      </Text>
      <Text color={look.fg} variant="bodyStrong">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
});
