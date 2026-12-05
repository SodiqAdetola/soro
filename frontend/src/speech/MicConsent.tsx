// Microphone consent (T118; FR-024; constitution Principle IX; docs/design/README.md
// "Microphone consent"). Shown in place of the exercise before the first recording. It says what
// the microphone is used for, that the recording is used only to check that answer and is then
// deleted, never played back, kept or shared, and where to withdraw consent. "Allow and continue"
// records `micConsent` on this device only (never synced); "Not now" is "can't speak now" for
// the rest of the lesson.
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Button } from '../ui/Button.tsx';
import { InfoCard } from '../ui/InfoCard.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';

export function MicConsent({ onAllow, onNotNow }: { onAllow: () => void; onNotNow: () => void }) {
  const t = useT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.wrap}>
      <InfoCard
        testID="mic-consent"
        title={t('speaking.consent.title')}
        body={
          <View style={styles.body}>
            <Text color="textMuted">{t('speaking.consent.body')}</Text>
            <Text color="textMuted">{t('speaking.consent.use')}</Text>
            <Text color="textMuted">{t('speaking.consent.withdraw')}</Text>
          </View>
        }
      >
        <Button
          label={t('speaking.consent.allow')}
          onPress={onAllow}
          testID="mic-consent-allow"
          block
        />
        <Button
          label={t('speaking.consent.notNow')}
          variant="secondary"
          onPress={onNotNow}
          testID="mic-consent-not-now"
          block
        />
      </InfoCard>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: { padding: t.space[5] },
    body: { gap: t.space[2], paddingTop: t.space[2] },
  });
