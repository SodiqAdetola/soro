// Sign out (T097; FR-047). Before signing out the learner is told about changes that have not
// reached their account yet and offered to sync first. Signing out removes the account's data
// from this phone; the app then starts a new anonymous identity.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { signOut, syncNow } from '../../src/identity/account.ts';
import { useIdentity } from '../../src/identity/IdentityProvider.tsx';
import { unsyncedCount } from '../../src/sync/client.ts';
import { Button } from '../../src/ui/Button.tsx';
import { useBack } from '../../src/navigation/useBack.ts';
import { Screen } from '../../src/ui/Screen.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export function SignOutScreen({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const db = useDb();
  const styles = useStyles(makeStyles);
  const back = useBack('/settings');
  const { deps, restart } = useIdentity();
  const [unsynced, setUnsynced] = useState<number>();
  const [failed, setFailed] = useState<'offline' | 'error'>();
  const [busy, setBusy] = useState(false);

  const count = useCallback(async () => setUnsynced(await unsyncedCount(db)), [db]);
  useEffect(() => {
    void count();
  }, [count]);

  const sync = async () => {
    if (!deps || busy) return;
    setBusy(true);
    setFailed(undefined);
    try {
      if (!(await deps.online()) || !(await syncNow(deps))) setFailed('offline');
      await count();
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!deps || busy) return;
    setBusy(true);
    try {
      await signOut(deps);
      await restart();
      onDone();
    } catch {
      setFailed('error');
      setBusy(false);
    }
  };

  if (unsynced === undefined)
    return (
      <Screen testID="sign-out-screen">
        <ScreenHeader onBack={back} />
      </Screen>
    );
  return (
    <Screen testID="sign-out-screen">
      <ScreenHeader onBack={back} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text variant="displayL" accessibilityRole="header">
          {t('account.signOutConfirm.title')}
        </Text>
        <Text color="textMuted">{t('account.signOutConfirm.body')}</Text>
        {unsynced > 0 && (
          <Text testID="sign-out-unsynced" accessibilityRole="alert">
            {t('account.signOutConfirm.unsynced', { count: unsynced })}
          </Text>
        )}
        {failed && (
          <Text color="incorrect" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(failed === 'offline' ? 'account.offline' : 'account.error')}
          </Text>
        )}
        <View style={styles.actions}>
          {unsynced > 0 && (
            <Button
              testID="sign-out-sync"
              label={t('account.signOutConfirm.sync')}
              block
              disabled={busy}
              onPress={() => void sync()}
            />
          )}
          <Button
            testID="sign-out-confirm"
            label={t(
              unsynced > 0
                ? 'account.signOutConfirm.confirmAnyway'
                : 'account.signOutConfirm.confirm',
            )}
            variant={unsynced > 0 ? 'secondary' : 'primary'}
            block
            disabled={busy || !deps}
            onPress={() => void confirm()}
          />
          <Button label={t('account.signOutConfirm.cancel')} variant="ghost" onPress={onCancel} />
        </View>
      </ScrollView>
    </Screen>
  );
}

export default function SignOutRoute() {
  const router = useRouter();
  return (
    <SignOutScreen onDone={() => router.dismissTo('/course')} onCancel={() => router.back()} />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[4], gap: t.space[5] },
    actions: { gap: t.space[3] },
  });
