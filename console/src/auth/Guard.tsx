// The signed-in guard (spec 002 T034): what shows instead of a route until the reviewer can use
// the console.
import type { ReactNode } from 'react';
import { useConsoleT } from '../i18n/index.ts';
import { Loading } from '../ui/states.tsx';
import { useAuth } from './AuthProvider.tsx';
import { Gate, SignIn } from './SignIn.tsx';

export function Guard({ children }: { children: ReactNode }) {
  const t = useConsoleT();
  const auth = useAuth();
  const s = auth.state;
  switch (s.kind) {
    case 'loading':
      return <Loading />;
    case 'noConsoleToken':
      return (
        <Gate
          testID="no-console-token"
          title={t('console.token.title')}
          body={t('console.token.body')}
          next={t('console.token.next')}
        />
      );
    case 'unreachable':
      return (
        <Gate
          testID="bridge-unreachable"
          title={t('console.unreachable.title')}
          body={t('console.unreachable.body')}
        />
      );
    case 'signedOut':
      return <SignIn ended={s.ended} />;
    case 'notReviewer':
      return (
        <Gate
          testID="not-a-reviewer"
          title={t('console.notReviewer.title')}
          body={t('console.notReviewer.body')}
          action={{ label: t('console.notReviewer.signOut'), onPress: () => void auth.signOut() }}
        />
      );
    case 'signedIn':
      return <>{children}</>;
  }
}
