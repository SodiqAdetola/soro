// ProgressBar (T043): exposes its value to screen readers as a progress bar ("3 of 12").
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { color, radius } from './tokens.ts';

export function ProgressBar({
  done,
  total,
  accessibilityLabel,
}: {
  done: number;
  total: number;
  accessibilityLabel: string;
}) {
  const t = useT();
  const safeTotal = Math.max(total, 1);
  const clamped = Math.min(Math.max(done, 0), safeTotal);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: t('ui.progress.value', { done: clamped, total: safeTotal }) }}
      style={styles.track}
    >
      <View style={[styles.fill, { width: `${(clamped / safeTotal) * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.border,
  },
  fill: { height: '100%', backgroundColor: color.primary },
});
