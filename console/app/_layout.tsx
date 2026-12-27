// The review console's root layout (spec 002 T011; filled in by T034): the learner app's theme
// and the console's strings around every route.
import { ThemeProvider } from '@soro/frontend/theme';
import { Slot } from 'expo-router';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';

export default function RootLayout() {
  return (
    <ThemeProvider>
      <ConsoleI18nProvider>
        <Slot />
      </ConsoleI18nProvider>
    </ThemeProvider>
  );
}
