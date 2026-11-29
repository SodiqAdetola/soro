// ProgressBar (T043, T221; bundle.css `.so-progress`): an `accent` fill on a `surface-sunken`
// pill track, with the count beside it ("3 of 12"). Screen readers hear it once, as a progress
// bar with that value.
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function ProgressBar({
  done,
  total,
  accessibilityLabel,
  showCount = true,
}: {
  done: number;
  total: number;
  accessibilityLabel: string;
  showCount?: boolean;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const safeTotal = Math.max(total, 1);
  const clamped = Math.min(Math.max(done, 0), safeTotal);
  const value = t('ui.progress.value', { done: clamped, total: safeTotal });
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: value }}
      style={styles.row}
    >
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${(clamped / safeTotal) * 100}%` }]} />
      </View>
      {showCount && (
        <Text variant="label" color="textMuted" style={styles.count}>
          {value}
        </Text>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space[3] },
    track: {
      flex: 1,
      height: t.size.progress,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.surfaceSunken,
      overflow: 'hidden',
    },
    fill: { height: '100%', borderRadius: t.radius.pill, backgroundColor: t.color.accent },
    count: { minWidth: t.size.touch, textAlign: 'right' },
  });
