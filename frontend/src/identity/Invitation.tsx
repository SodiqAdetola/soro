// The account invitation (T096, T232; FR-041, FR-042, FR-044; docs/design/screens.md 6). An
// InfoCard on `surface`, never a modal and never on `brand-field` (README "Colour": calls to
// action never use it), with a `primary` "Create an account" button and a "Not now" text button,
// like the settings call to action. On a platform where anonymous
// progress cannot survive a reinstall it adds the "at risk" notice. Learners aged 13-17 get the
// `invite.teen.*` wording: neutral information, with no urgency or fear of loss.
import { StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import { Button } from '../ui/Button.tsx';
import { InfoCard } from '../ui/InfoCard.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';

export function Invitation({
  ageBand,
  reinstallSafe,
  onCreate,
  onDismiss,
}: {
  ageBand: '13-17' | 'adult' | null;
  reinstallSafe: boolean;
  onCreate: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  // Anything other than a known adult gets the neutral wording.
  const v = ageBand === 'adult' ? 'adult' : 'teen';
  const key = (k: 'title' | 'body' | 'atRisk') => `invite.${v}.${k}` as MessageKey;
  return (
    <InfoCard
      testID="invitation"
      title={t(key('title'))}
      body={
        <View style={styles.body}>
          <Text color="textMuted">{t(key('body'))}</Text>
          {!reinstallSafe && <Text testID="invitation-at-risk">{t(key('atRisk'))}</Text>}
        </View>
      }
    >
      <View style={styles.actions}>
        <Button label={t('invite.create')} onPress={onCreate} />
        <Button label={t('invite.notNow')} variant="ghost" onPress={onDismiss} />
      </View>
    </InfoCard>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    body: { gap: t.space[2] },
    actions: { gap: t.space[2] },
  });
