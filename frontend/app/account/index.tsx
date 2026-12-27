// Create an account or sign in (T097; FR-043, FR-045). Email codes always; Google and Apple only
// once their R-02 check has passed (T094: `extra.oauthProviders`, empty by default; Apple on
// iOS only). A learner who has lost access to their email or provider can contact support.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { withProvider } from '../../src/identity/account.ts';
import { useIdentity } from '../../src/identity/IdentityProvider.tsx';
import { accountErrorMessage, type Shown } from '../../src/identity/messages.ts';
import type { OAuthProvider } from '../../src/identity/session.ts';
import { Button } from '../../src/ui/Button.tsx';
import { useBack } from '../../src/navigation/useBack.ts';
import { Screen } from '../../src/ui/Screen.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';
import type { AccountMode } from './email.tsx';

export function AccountMethodsScreen({
  mode: initialMode,
  onEmail,
  onDone,
}: {
  mode: AccountMode;
  onEmail: (mode: AccountMode) => void;
  onDone: () => void;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const { deps, services, refresh } = useIdentity();
  const [mode, setMode] = useState(initialMode);
  const [shown, setShown] = useState<Shown>();
  const [support, setSupport] = useState(false);
  const [busy, setBusy] = useState(false);
  const providers = services?.oauthProviders ?? [];
  const back = useBack('/settings');

  const provider = async (p: OAuthProvider) => {
    if (busy) return;
    if (!deps) return setShown({ key: 'account.offline' });
    setBusy(true);
    setShown(undefined);
    try {
      const r = await withProvider(deps, p, mode === 'create' ? 'link' : 'signIn');
      if (r === null) return;
      if (r.ok) {
        await refresh();
        onDone();
        return;
      }
      if (r.error === 'TAKEN') setMode('signIn');
      setShown(
        r.error === 'FAILED' ? { key: 'account.oauthFailed' } : accountErrorMessage(r.error),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="account-screen">
      <ScreenHeader onBack={back} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text variant="displayL" accessibilityRole="header">
          {t(mode === 'create' ? 'account.email.createTitle' : 'account.email.signInTitle')}
        </Text>
        <View style={styles.actions}>
          <Button
            testID="account-with-email"
            label={t('account.withEmail')}
            block
            onPress={() => onEmail(mode)}
          />
          {providers.includes('google') && (
            <Button
              testID="account-with-google"
              label={t('account.withGoogle')}
              variant="secondary"
              block
              disabled={busy}
              onPress={() => void provider('google')}
            />
          )}
          {providers.includes('apple') && (
            <Button
              testID="account-with-apple"
              label={t('account.withApple')}
              variant="secondary"
              block
              disabled={busy}
              onPress={() => void provider('apple')}
            />
          )}
        </View>
        {shown && (
          <Text
            color="incorrect"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID="account-error"
          >
            {t(shown.key, shown.values)}
          </Text>
        )}
        {mode === 'create' ? (
          <Button label={t('account.signIn')} variant="ghost" onPress={() => setMode('signIn')} />
        ) : (
          <>
            <Button
              testID="account-support"
              label={t('account.support')}
              variant="ghost"
              onPress={() => setSupport((s) => !s)}
            />
            {support && (
              <Text color="textMuted" testID="account-support-body">
                {services?.supportEmail
                  ? t('account.supportBody', { email: services.supportEmail })
                  : t('account.supportGeneric')}
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function AccountRoute() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return (
    <AccountMethodsScreen
      mode={mode === 'signIn' ? 'signIn' : 'create'}
      onEmail={(m) => router.push({ pathname: '/account/email', params: { mode: m } })}
      onDone={() => router.dismissTo('/settings')}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[4], gap: t.space[5] },
    actions: { gap: t.space[3] },
  });
