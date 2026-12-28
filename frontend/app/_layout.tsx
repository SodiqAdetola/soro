// The root layout (T038, T217, T219, T220, T229): safe-area insets for every screen (FR-076), the theme
// (FR-075) and its status bar, the bundled fonts (FR-077), the interface language, the engine
// self-check (T156), then the database, where the learner's theme preference and
// playback speed are restored, then
// the age screen and the identity (T088, T092), and background sync (T080).
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { DbGate } from '../src/db/DbGate.tsx';
import { I18nProvider, pickLocale } from '../src/i18n/index.ts';
import { IdentityProvider } from '../src/identity/IdentityProvider.tsx';
import { EngineGate } from '../src/lesson/EngineGate.tsx';
import { PlaybackSpeedProvider } from '../src/lesson/playback-speed.tsx';
import { ROOT_STACK_ROUTES, stackScreenOptions, type RouteName } from '../src/navigation/routes.ts';
import { ThemePreferenceLoader } from '../src/settings/Appearance.tsx';
import { PlaybackSpeedLoader } from '../src/settings/PlaybackSpeed.tsx';
import { BackgroundSync } from '../src/sync/BackgroundSync.tsx';
import { FontGate } from '../src/ui/fonts.tsx';
import { ThemeProvider, ThemedStatusBar, useTheme } from '../src/ui/theme.tsx';

const locale = pickLocale(getLocales().map((l) => l.languageTag));

/** Screens and their transitions are painted on `bg`, so no flash of another colour. The tabs
 * (Learn, Settings) are the first screen; screens pushed over them keep the iOS swipe-back
 * gesture and the Android back button, and lessons open as full-screen modals with no gesture
 * (src/navigation/routes.ts; docs/design/README.md "Navigation"). Each screen draws its own
 * header (ScreenHeader), so the native one is hidden and headers never stack. */
function ThemedStack() {
  const { color } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      {ROOT_STACK_ROUTES.map((name) => (
        <Stack.Screen
          key={name}
          name={name}
          options={name === '(tabs)' ? {} : stackScreenOptions(name as RouteName)}
        />
      ))}
    </Stack>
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
                <PlaybackSpeedProvider>
                  <PlaybackSpeedLoader />
                  <IdentityProvider>
                    <BackgroundSync />
                    <ThemedStack />
                  </IdentityProvider>
                </PlaybackSpeedProvider>
              </DbGate>
            </EngineGate>
          </I18nProvider>
        </FontGate>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
