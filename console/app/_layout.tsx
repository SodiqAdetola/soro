// The review console's root layout (spec 002 T034): the learner app's theme, the console's
// strings, the reviewer's sign-in (with the console token's hand-over), the signed-in guard, the
// navigation shell with keyboard help, and the polite live region.
import { ThemeProvider } from '@soro/frontend/theme';
import { Slot, usePathname } from 'expo-router';
import Head from 'expo-router/head';
import { AuthProvider } from '../src/auth/AuthProvider.tsx';
import { Guard } from '../src/auth/Guard.tsx';
import { ConsoleI18nProvider, useConsoleT } from '../src/i18n/index.ts';
import { LiveRegion } from '../src/ui/LiveRegion.tsx';
import { Shell } from '../src/ui/Shell.tsx';

export default function RootLayout() {
  const path = usePathname();
  return (
    <ThemeProvider>
      <ConsoleI18nProvider>
        <Title />
        <AuthProvider>
          <LiveRegion>
            {path === '/sign-in' ? (
              <Slot />
            ) : (
              <Guard>
                <Shell>
                  <Slot />
                </Shell>
              </Guard>
            )}
          </LiveRegion>
        </AuthProvider>
      </ConsoleI18nProvider>
    </ThemeProvider>
  );
}

/** The page's title (WCAG 2.4.2). */
function Title() {
  const t = useConsoleT();
  return (
    <Head>
      <title>{t('console.title')}</title>
    </Head>
  );
}
