// The score explanation (T285; README "ScoreChip"): a short sheet like the Tip sheet saying what
// the score counts, that it never goes down, and that it is not a certificate.
import { Modal, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Button } from '../ui/Button.tsx';
import { useBottomInset } from '../ui/Screen.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';

export function ScoreSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const bottom = useBottomInset();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[styles.sheet, { paddingBottom: styles.sheet.paddingBottom + bottom }]}
          testID="score-sheet"
        >
          <Text variant="title" accessibilityRole="header">
            {t('course.score.title')}
          </Text>
          <Text>{t('course.score.body')}</Text>
          <Button label={t('course.score.done')} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: t.color.surface,
      borderTopStartRadius: t.radius.l,
      borderTopEndRadius: t.radius.l,
      borderTopWidth: 1,
      borderColor: t.color.border,
      paddingTop: t.space[6],
      paddingHorizontal: t.space[5],
      paddingBottom: t.space[5],
      gap: t.space[4],
    },
  });
