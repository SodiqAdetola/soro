// RetryMarker (T235; FR-021, FR-031; docs/design/README.md "RetryMarker"): marks an exercise shown
// again after an incorrect answer. "Missed earlier" is said in words beside an icon, never by
// colour alone, and screen readers read it before the exercise.
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function RetryMarker({ testID }: { testID?: string }) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const label = t('lesson.missedEarlier');
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={styles.marker}
      testID={testID}
    >
      <Icon name="retry" size={16} color="textMuted" />
      <Text variant="label" color="textMuted">
        {label}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    marker: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: t.space[1],
      paddingHorizontal: t.space[2],
      paddingVertical: 2,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.surfaceSunken,
    },
  });
