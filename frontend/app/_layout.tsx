// The root layout (T038, T217, T219, T220): safe-area insets for every screen (FR-076), the theme
// (FR-075) and its status bar, the bundled fonts (FR-077), the interface language, the engine
// self-check (T156), then the database, where the learner's theme preference is restored, then
// the age screen and the identity (T088, T092), and background sync (T080).
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { DbGate } from '../src/db/DbGate.tsx';
import { I18nProvider, pickLocale } from '../src/i18n/index.ts';
import { IdentityProvider } from '../src/identity/IdentityProvider.tsx';
import { EngineGate } from '../src/lesson/EngineGate.tsx';
import { ThemePreferenceLoader } from '../src/settings/Appearance.tsx';
import { BackgroundSync } from '../src/sync/BackgroundSync.tsx';
import { FontGate } from '../src/ui/fonts.tsx';
import { ThemeProvider, ThemedStatusBar, useTheme } from '../src/ui/theme.tsx';

const locale = pickLocale(getLocales().map((l) => l.languageTag));

/** Screens and their transitions are painted on `bg`, so no flash of another colour. */
function ThemedStack() {
  const { color } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <ThemedStatusBar />
        <FontGate>
          <I18nProvider locale={locale}>
            <EngineGate>
              <DbGate>
                <ThemePreferenceLoader />
                <IdentityProvider>
                  <BackgroundSync />
                  <ThemedStack />
                </IdentityProvider>
              </DbGate>
            </EngineGate>
          </I18nProvider>
        </FontGate>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
