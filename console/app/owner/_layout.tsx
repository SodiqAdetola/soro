// Owner-only screens (contracts/console-ui.md "Routes", `/owner/*`): the maintainer only (the
// backend checks the admin role again on every call). Absent from a hosted build (T035).
import { Slot } from 'expo-router';
import { useAuth } from '../../src/auth/AuthProvider.tsx';
import { Gate } from '../../src/auth/SignIn.tsx';
import { useConsoleT } from '../../src/i18n/index.ts';
import { OwnerProvider } from '../../src/owner/context.tsx';

export default function OwnerLayout() {
  const t = useConsoleT();
  const auth = useAuth();
  if (auth.state.kind !== 'signedIn' || !auth.state.session.isMaintainer) {
    return (
      <Gate
        testID="owner-only"
        title={t('console.ownerOnly.title')}
        body={t('console.ownerOnly.body')}
      />
    );
  }
  return (
    <OwnerProvider>
      <Slot />
    </OwnerProvider>
  );
}
