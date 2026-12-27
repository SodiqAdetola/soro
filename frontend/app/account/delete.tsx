// Delete the account, or an anonymous learner's data (T097, T098; FR-048, FR-049). It needs an
// explicit confirmation and a connection: offline, nothing is deleted and the learner is told
// why (OFFLINE_REQUIRED). Afterwards everything is gone from Soro and from this phone, age
// screen included, so the app starts again from the beginning.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { deleteIdentity } from '../../src/identity/account.ts';
import { useIdentity } from '../../src/identity/IdentityProvider.tsx';
import { Button } from '../../src/ui/Button.tsx';
import { useBack } from '../../src/navigation/useBack.ts';
import { Screen } from '../../src/ui/Screen.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export function DeleteAccountScreen({ onCancel }: { onCancel: () => void }) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const back = useBack('/settings');
  const { deps, identity, reset } = useIdentity();
  const [failed, setFailed] = useState<'offline' | 'error'>();
  const [busy, setBusy] = useState(false);
  const anonymous = !identity || identity.isAnonymous;

  const confirm = async () => {
    if (busy) return;
    if (!deps) return setFailed('offline');
    setBusy(true);
    setFailed(undefined);
    const r = await deleteIdentity(deps);
    if (r.ok) return reset();
    setFailed(r.error === 'OFFLINE_REQUIRED' ? 'offline' : 'error');
    setBusy(false);
  };

  return (
    <Screen testID="delete-account-screen">
      <ScreenHeader onBack={back} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text variant="displayL" accessibilityRole="header">
          {t(anonymous ? 'account.delete.titleAnonymous' : 'account.delete.title')}
        </Text>
        <Text color="textMuted">{t('account.delete.body')}</Text>
        {failed && (
          <Text
            testID="delete-error"
            color="incorrect"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {t(failed === 'offline' ? 'account.offline' : 'account.error')}
          </Text>
        )}
        <View style={styles.actions}>
          <Button
            testID="delete-confirm"
            label={t('account.delete.confirm')}
            tone="incorrect"
            block
            disabled={busy}
            onPress={() => void confirm()}
          />
          <Button label={t('account.delete.cancel')} variant="ghost" onPress={onCancel} />
        </View>
      </ScrollView>
    </Screen>
  );
}

export default function DeleteAccountRoute() {
  const router = useRouter();
  return <DeleteAccountScreen onCancel={() => router.back()} />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[4], gap: t.space[5] },
    actions: { gap: t.space[3] },
  });
