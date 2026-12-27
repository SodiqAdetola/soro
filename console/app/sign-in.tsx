// `/sign-in` (contracts/console-ui.md "Routes"): sign in, then the dashboard. Anywhere else, the
// guard shows sign-in in place, so the reviewer stays where they were.
import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth/AuthProvider.tsx';
import { Guard } from '../src/auth/Guard.tsx';

export default function SignInRoute() {
  const auth = useAuth();
  if (auth.state.kind === 'signedIn') return <Redirect href="/" />;
  return (
    <Guard>
      <Redirect href="/" />
    </Guard>
  );
}
