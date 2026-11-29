// Email-code sign-up and sign-in (T097, T093; FR-043, FR-045; docs/design/README.md TextField).
// There is no password: the learner enters an email, then the code sent to it.
//   create  links the email to the anonymous learner, keeping the same ID and progress. If the
//           address already has an account, the learner can sign in to it instead;
//   signIn  signs in to an account and merges this phone's progress into it.
// The code field accepts the length the project issues (6 to 10 digits, research R-03).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { finishEmailLink, finishEmailSignIn } from '../../src/identity/account.ts';
import {
  isEmail,
  requestCode,
  verifyCode,
  type CodePurpose,
} from '../../src/identity/email-code.ts';
import { useIdentity } from '../../src/identity/IdentityProvider.tsx';
import { accountErrorMessage, codeErrorMessage, type Shown } from '../../src/identity/messages.ts';
import { Button } from '../../src/ui/Button.tsx';
import { useBack } from '../../src/navigation/useBack.ts';
import { Screen } from '../../src/ui/Screen.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { TextField } from '../../src/ui/TextField.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export type AccountMode = 'create' | 'signIn';

export function EmailCodeScreen({
  mode: initialMode,
  onDone,
}: {
  mode: AccountMode;
  onDone: () => void;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const back = useBack('/settings');
  const { deps, sessionBackend, refresh } = useIdentity();
  const [mode, setMode] = useState(initialMode);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [shown, setShown] = useState<Shown>();
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const purpose: CodePurpose = mode === 'create' ? 'link' : 'signIn';

  const guard = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setShown(undefined);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    guard(async () => {
      setTaken(false);
      if (!isEmail(email)) return setShown({ key: 'account.email.invalid' });
      const backend = await sessionBackend();
      if (!backend) return setShown({ key: 'account.offline' });
      const r = await requestCode(backend, email, purpose);
      if (r.ok) {
        setCode('');
        setStep('code');
        return;
      }
      if (r.error === 'TAKEN') setTaken(true);
      setShown(codeErrorMessage(r));
    });

  const verify = () =>
    guard(async () => {
      const backend = await sessionBackend();
      if (!backend || !deps) return setShown({ key: 'account.offline' });
      const r = await verifyCode(backend, email, code, purpose);
      if (!r.ok) return setShown(codeErrorMessage(r));
      const done =
        mode === 'create'
          ? await finishEmailLink(deps, r.session)
          : await finishEmailSignIn(deps, r.session);
      if (!done.ok) return setShown(accountErrorMessage(done.error));
      await refresh();
      onDone();
    });

  const error = shown && (
    <Text
      color="incorrect"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="account-error"
    >
      {t(shown.key, shown.values)}
    </Text>
  );

  return (
    <Screen testID="account-email-screen">
      <ScreenHeader onBack={back} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {step === 'email' ? (
          <>
            <Text variant="displayL" accessibilityRole="header">
              {t(mode === 'create' ? 'account.email.createTitle' : 'account.email.signInTitle')}
            </Text>
            <Text color="textMuted">{t('account.email.intro')}</Text>
            <TextField
              testID="account-email"
              label={t('account.email.label')}
              value={email}
              onChange={(v) => {
                setEmail(v);
                setShown(undefined);
                setTaken(false);
              }}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => void send()}
            />
            {error}
            <View style={styles.actions}>
              <Button
                testID="account-send"
                label={t('account.email.send')}
                block
                disabled={busy}
                onPress={() => void send()}
              />
              {taken && (
                <Button
                  testID="account-use-sign-in"
                  label={t('account.email.useSignIn')}
                  variant="secondary"
                  block
                  onPress={() => {
                    setMode('signIn');
                    setTaken(false);
                    setShown(undefined);
                  }}
                />
              )}
            </View>
          </>
        ) : (
          <>
            <Text variant="displayL" accessibilityRole="header">
              {t('account.email.codeTitle')}
            </Text>
            <Text color="textMuted">{t('account.email.codeBody', { email: email.trim() })}</Text>
            <TextField
              testID="account-code"
              label={t('account.email.codeLabel')}
              value={code}
              onChange={(v) => {
                setCode(v);
                setShown(undefined);
              }}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
              returnKeyType="done"
              onSubmitEditing={() => void verify()}
            />
            {error}
            <View style={styles.actions}>
              <Button
                testID="account-verify"
                label={t('account.email.verify')}
                block
                disabled={busy}
                onPress={() => void verify()}
              />
              <Button
                label={t('account.email.resend')}
                variant="secondary"
                block
                disabled={busy}
                onPress={() => void send()}
              />
              <Button
                label={t('account.email.changeEmail')}
                variant="ghost"
                onPress={() => {
                  setStep('email');
                  setShown(undefined);
                }}
              />
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function EmailCodeRoute() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return (
    <EmailCodeScreen
      mode={mode === 'signIn' ? 'signIn' : 'create'}
      onDone={() => router.dismissTo('/settings')}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[4], gap: t.space[5] },
    actions: { gap: t.space[3] },
  });
