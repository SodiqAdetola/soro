// ScoreChip (T285; bundle.css `.so-score`; README "ScoreChip"): "Score 25" with the band chip
// "A1". Plain information: never animated and never coloured as a reward. Screen readers hear
// "Soro Score 25, level A1". With `onPress` it is a button that opens the explanation.
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function ScoreChip({
  score,
  band,
  onPress,
  testID,
}: {
  score: number;
  band: string;
  onPress?: () => void;
  testID?: string;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const label = t('course.score.a11y', { score, band });
  const body = (
    <>
      <Text variant="bodyStrong">{t('course.score.value', { score })}</Text>
      <View style={styles.band}>
        <Text variant="label" color="accentText">
          {band}
        </Text>
      </View>
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.chip}
      testID={testID}
    >
      {body}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={styles.chip} testID={testID}>
      {body}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    chip: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      minHeight: t.size.touch,
      paddingHorizontal: t.space[3],
      paddingVertical: t.space[1],
      borderRadius: t.radius.pill,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surface,
    },
    band: {
      backgroundColor: t.color.accentSubtle,
      borderRadius: t.radius.pill,
      paddingHorizontal: t.space[2],
      paddingVertical: 2,
    },
  });
