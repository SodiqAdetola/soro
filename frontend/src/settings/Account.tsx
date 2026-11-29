// The Account settings section (T097; FR-043, FR-047, FR-048; docs/design/screens.md 7). An
// anonymous learner sees a brand card inviting them to create an account (or sign in), then a
// destructive "Delete my data". A signed-in learner sees their email, Sign out and Delete account.
// 13-17s get the neutral `invite.teen.*` wording (FR-044).
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { useOptionalIdentity } from '../identity/IdentityProvider.tsx';
import { Button } from '../ui/Button.tsx';
import { InfoCard } from '../ui/InfoCard.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import type { SettingsSection } from './registry.ts';

export function AccountSettings() {
  const t = useT();
  const router = useRouter();
  const styles = useStyles(makeStyles);
  const identity = useOptionalIdentity()?.identity ?? null;

  if (identity && !identity.isAnonymous) {
    return (
      <View style={styles.stack} testID="account-signed-in">
        <Text>
          {identity.email
            ? t('account.signedInAs', { email: identity.email })
            : t('account.signedIn')}
        </Text>
        <Button
          testID="account-sign-out"
          label={t('account.signOut')}
          variant="secondary"
          block
          onPress={() => router.push('/account/sign-out')}
        />
        <Button
          testID="account-delete"
          label={t('account.deleteAccount')}
          variant="ghost"
          tone="incorrect"
          onPress={() => router.push('/account/delete')}
        />
      </View>
    );
  }

  const v = identity?.ageBand === 'adult' ? 'adult' : 'teen';
  return (
    <View style={styles.stack} testID="account-anonymous">
      <InfoCard
        variant="brand"
        title={t(v === 'adult' ? 'invite.adult.title' : 'invite.teen.title')}
        body={
          <Text color="onBrandMuted">
            {t(v === 'adult' ? 'invite.adult.body' : 'invite.teen.body')}
          </Text>
        }
      >
        <View style={styles.stack}>
          <Button
            testID="account-create"
            label={t('account.create')}
            onPress={() => router.push({ pathname: '/account', params: { mode: 'create' } })}
          />
          <Button
            testID="account-sign-in"
            label={t('account.signIn')}
            variant="secondary"
            onPress={() => router.push({ pathname: '/account', params: { mode: 'signIn' } })}
          />
        </View>
      </InfoCard>
      <Button
        testID="account-delete"
        label={t('account.deleteData')}
        variant="ghost"
        tone="incorrect"
        onPress={() => router.push('/account/delete')}
      />
    </View>
  );
}

export const ACCOUNT_SECTION: SettingsSection = {
  id: 'account',
  order: 30,
  titleKey: 'settings.account.title',
  Component: AccountSettings,
};

const makeStyles = (t: Theme) => StyleSheet.create({ stack: { gap: t.space[3] } });
