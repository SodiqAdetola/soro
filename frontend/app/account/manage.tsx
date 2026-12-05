// The Account screen for a signed-in learner (T230; FR-047, FR-048; docs/design/screens.md 7),
// pushed from the email row in Settings. A ScreenHeader with Back and the title; a group with
// the email and a Sign out row (chevron: it pushes the sign-out confirmation); then
// "Delete account" as a destructive text button, which pushes the delete confirmation.
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { useOptionalIdentity } from '../../src/identity/IdentityProvider.tsx';
import { useBack } from '../../src/navigation/useBack.ts';
import { Button } from '../../src/ui/Button.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { SettingsGroup, SettingsRow } from '../../src/ui/SettingsGroup.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export function AccountManageScreen({
  onSignOut,
  onDelete,
}: {
  onSignOut: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const back = useBack('/settings');
  const identity = useOptionalIdentity()?.identity ?? null;
  const signedIn = !!identity && !identity.isAnonymous;
  return (
    <Screen testID="account-manage-screen">
      <ScreenHeader title={t('account.title')} onBack={back} />
      <ScrollView contentContainerStyle={styles.page}>
        {signedIn && (
          <>
            <SettingsGroup>
              <SettingsRow
                label={identity.email ?? t('account.signedIn')}
                {...(identity.email ? { sub: t('account.signedIn') } : {})}
              />
              <SettingsRow
                testID="account-sign-out"
                label={t('account.signOut')}
                onPress={onSignOut}
              />
            </SettingsGroup>
            <View style={styles.footer}>
              <Button
                testID="account-delete"
                label={t('account.deleteAccount')}
                variant="destructive"
                onPress={onDelete}
              />
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function AccountManageRoute() {
  const router = useRouter();
  return (
    <AccountManageScreen
      onSignOut={() => router.push('/account/sign-out')}
      onDelete={() => router.push('/account/delete')}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[4], gap: t.space[6] },
    footer: { alignItems: 'center' },
  });
