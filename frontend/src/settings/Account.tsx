// The Account settings group (T097, T230; FR-043, FR-047, FR-048; docs/design/screens.md 7). It
// sits on `surface` like every settings group, never on `brand-field`. An anonymous learner sees
// the call to action to create an account, with a `primary` button, or to sign in; below all the
// groups, a destructive "Delete my data". A signed-in learner sees a row with their email that
// pushes the Account screen (Sign out, Delete account). 13-17s get the neutral `invite.teen.*`
// wording (FR-044).
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { useOptionalIdentity } from '../identity/IdentityProvider.tsx';
import { Button } from '../ui/Button.tsx';
import { SettingsCallout, SettingsGroup, SettingsRow } from '../ui/SettingsGroup.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import type { SettingsSection, SettingsSectionProps } from './registry.ts';

const useSignedIn = () => {
  const identity = useOptionalIdentity()?.identity ?? null;
  return { identity, signedIn: !!identity && !identity.isAnonymous };
};

export function AccountSettings({ title, testID }: SettingsSectionProps) {
  const t = useT();
  const router = useRouter();
  const styles = useStyles(makeStyles);
  const { identity, signedIn } = useSignedIn();

  if (signedIn && identity)
    return (
      <SettingsGroup title={title} testID={testID}>
        <SettingsRow
          testID="account-signed-in"
          label={
            identity.email
              ? t('account.signedInAs', { email: identity.email })
              : t('account.signedIn')
          }
          onPress={() => router.push('/account/manage')}
        />
      </SettingsGroup>
    );

  const v = identity?.ageBand === 'adult' ? 'adult' : 'teen';
  return (
    <SettingsGroup title={title} testID={testID}>
      <SettingsCallout
        testID="account-anonymous"
        title={t(v === 'adult' ? 'invite.adult.title' : 'invite.teen.title')}
        body={t(v === 'adult' ? 'invite.adult.body' : 'invite.teen.body')}
      >
        <View style={styles.actions}>
          <Button
            testID="account-create"
            label={t('account.create')}
            block
            onPress={() => router.push({ pathname: '/account', params: { mode: 'create' } })}
          />
          <Button
            testID="account-sign-in"
            label={t('account.signIn')}
            variant="ghost"
            block
            onPress={() => router.push({ pathname: '/account', params: { mode: 'signIn' } })}
          />
        </View>
      </SettingsCallout>
    </SettingsGroup>
  );
}

/** Below all the groups: "Delete my data" for an anonymous learner. A signed-in learner deletes
 * their account from the Account screen. */
function AccountFooter() {
  const t = useT();
  const router = useRouter();
  const { signedIn } = useSignedIn();
  if (signedIn) return null;
  return (
    <Button
      testID="account-delete"
      label={t('account.deleteData')}
      variant="destructive"
      onPress={() => router.push('/account/delete')}
    />
  );
}

export const ACCOUNT_SECTION: SettingsSection = {
  id: 'account',
  order: 30,
  titleKey: 'settings.account.title',
  Component: AccountSettings,
  Footer: AccountFooter,
};

const makeStyles = (t: Theme) => StyleSheet.create({ actions: { gap: t.space[2] } });
