// SectionHeader (T205; FR-069, FR-074; docs/design/README.md "SectionHeader"): a course section's
// CEFR level above its units: a level chip and the level name, both from locale keys
// (`course.level.A1`, `course.levelName.A1`), never from content (FR-052).
import type { CefrLevel } from '@soro/content-schema';
import { StyleSheet, View } from 'react-native';
import { useTDynamic } from '../i18n/index.ts';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function SectionHeader({ level, testID }: { level: CefrLevel; testID?: string }) {
  const t = useTDynamic();
  const styles = useStyles(makeStyles);
  const code = t(`course.level.${level}`) ?? level;
  const name = t(`course.levelName.${level}`) ?? '';
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={t('course.sectionA11y', { level: code, name }) ?? code}
      style={styles.row}
      testID={testID}
    >
      <View style={styles.chip}>
        <Text variant="label" color="accentText">
          {code}
        </Text>
      </View>
      <Text variant="title">{name}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      paddingVertical: t.space[2],
    },
    chip: {
      backgroundColor: t.color.accentSubtle,
      borderRadius: t.radius.pill,
      paddingVertical: t.space[1],
      paddingHorizontal: t.space[3],
    },
  });
