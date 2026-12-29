// A review state in words, never by colour alone (docs/design/README.md "Review-state chip").
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View } from 'react-native';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';

const KNOWN = [
  'drafted',
  'auto_checked',
  'in_review',
  'changes_requested',
  'approved',
  'withdrawn',
];

export function StateChip({ status }: { status: string }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const tone =
    status === 'in_review'
      ? styles.review
      : status === 'changes_requested'
        ? styles.changes
        : status === 'approved'
          ? styles.approved
          : styles.neutral;
  return (
    <View style={[styles.chip, tone]}>
      <Text
        variant="label"
        color={
          status === 'in_review'
            ? 'onPrimarySubtle'
            : status === 'drafted' || status === 'auto_checked' || status === 'withdrawn'
              ? 'textMuted'
              : 'text'
        }
      >
        {KNOWN.includes(status) ? t(`console.text.status.${status}` as ConsoleKey) : status}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    chip: {
      alignSelf: 'flex-start',
      paddingVertical: 2,
      paddingHorizontal: t.space[2],
      borderRadius: t.radius.pill,
    },
    neutral: { backgroundColor: t.color.surfaceSunken },
    review: { backgroundColor: t.color.primarySubtle },
    changes: { backgroundColor: t.color.incorrectSubtle },
    approved: { backgroundColor: t.color.correctSubtle },
  });
