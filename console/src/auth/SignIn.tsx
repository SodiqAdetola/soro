// Sign in by email code (spec 002 T032; research D4): the email, then the code. No anonymous
// sign-in, no password. When a session ended under an action, it says that action was not
// recorded; after signing in the reviewer is back where they were (the screen is shown in place
// of the route, which does not change).
import { Button, InfoCard, Text, TextField } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useConsoleT } from '../i18n/index.ts';
import { useAuth } from './AuthProvider.tsx';
import type { SignInFailure } from './client.ts';

/** The real reason in plain words; an unknown one is named rather than guessed at. */
function reason(t: ReturnType<typeof useConsoleT>, r: SignInFailure): string {
  switch (r.code) {
    case 'over_email_send_rate_limit': {
      const s = r.retryAfterSeconds;
      if (!s) return t('console.signIn.tooManyEmails');
      return s < 60
        ? t('console.signIn.tooManyEmailsSeconds', { count: s })
        : t('console.signIn.tooManyEmailsMinutes', { count: Math.ceil(s / 60) });
    }
    case 'over_request_rate_limit':
      return t('console.signIn.tooManyAttempts');
    case 'otp_disabled':
    case 'user_not_found':
      return t('console.signIn.noAccount');
    case 'validation_failed':
    case 'email_address_invalid':
      return t('console.signIn.badEmail');
    case 'otp_expired':
      return t('console.signIn.badCode');
    case 'UNREACHABLE':
    case 'NOT_READY':
      return t('console.signIn.unreachable');
    default:
      return t('console.signIn.failed', { code: r.code });
  }
}

export function SignIn({ ended = false }: { ended?: boolean }) {
  const t = useConsoleT();
  const auth = useAuth();
  const styles = useStyles(makeStyles);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const address = email.trim();
    if (!address) return setError(t('console.signIn.emailRequired'));
    setBusy(true);
    const r = await auth.sendCode(address);
    setBusy(false);
    if (!r.ok) return setError(reason(t, r));
    setError(undefined);
    setSentTo(address);
  };
  const verify = async () => {
    if (!sentTo) return;
    if (!code.trim()) return setError(t('console.signIn.codeRequired'));
    setBusy(true);
    const r = await auth.verifyCode(sentTo, code.trim());
    setBusy(false);
    if (!r.ok) setError(reason(t, r));
  };

  return (
    <View style={styles.page} testID="sign-in">
      <View style={styles.card}>
        <Text variant="title" role="heading">
          {t('console.signIn.title')}
        </Text>
        {ended ? (
          <View role="alert" testID="session-ended">
            <InfoCard title={t('console.signIn.title')} body={t('console.signIn.ended')} />
          </View>
        ) : null}
        {!sentTo ? (
          <>
            <Text color="textMuted">{t('console.signIn.intro')}</Text>
            <View style={styles.field}>
              <TextField
                label={t('console.signIn.email')}
                value={email}
                onChange={setEmail}
                inputMode="email"
                autoComplete="email"
                onSubmitEditing={() => void send()}
                {...(error ? { error } : {})}
                testID="sign-in-email"
              />
            </View>
            <Button
              label={t('console.signIn.sendCode')}
              disabled={busy}
              onPress={() => void send()}
            />
          </>
        ) : (
          <>
            <Text color="textMuted" role="status">
              {t('console.signIn.codeSent', { email: sentTo })}
            </Text>
            <View style={styles.field}>
              <TextField
                label={t('console.signIn.code')}
                value={code}
                onChange={setCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                onSubmitEditing={() => void verify()}
                {...(error ? { error } : {})}
                testID="sign-in-code"
              />
            </View>
            <Button
              label={t('console.signIn.verify')}
              disabled={busy}
              onPress={() => void verify()}
            />
            <Button
              label={t('console.signIn.otherEmail')}
              variant="ghost"
              onPress={() => {
                setSentTo(undefined);
                setCode('');
                setError(undefined);
              }}
            />
          </>
        )}
      </View>
    </View>
  );
}

/** A full-page message for the states before the console can be used. */
export function Gate({
  title,
  body,
  next,
  testID,
  action,
}: {
  title: string;
  body: string;
  next?: string;
  testID: string;
  action?: { label: string; onPress: () => void };
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.page} testID={testID}>
      <View style={styles.card} role="alert">
        <InfoCard title={title} body={body}>
          {next ? <Text variant="bodyStrong">{next}</Text> : null}
          {action ? (
            <Button label={action.label} variant="secondary" onPress={action.onPress} />
          ) : null}
        </InfoCard>
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: t.space[6],
      backgroundColor: t.color.bg,
    },
    card: { width: '100%', maxWidth: 480, gap: t.space[4] },
    // The app's TextField grows along a row (flexBasis 0); in this column it gets its own row.
    field: { flexDirection: 'row' },
  });
