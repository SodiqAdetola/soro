// Safe-area metrics and the app shell for tests (T220). An iPhone 15 in portrait has a 59 pt top
// inset (Dynamic Island) and a 34 pt bottom inset (home indicator). With initialMetrics the
// provider renders its children synchronously in Jest.
import type { ReactNode } from 'react';
import { SafeAreaProvider, type Metrics } from 'react-native-safe-area-context';
import { ThemeProvider, type ThemePreference } from '../../src/ui/theme.tsx';

export const IPHONE_15: Metrics = {
  frame: { x: 0, y: 0, width: 393, height: 852 },
  insets: { top: 59, bottom: 34, left: 0, right: 0 },
};

export function TestSafeArea({
  children,
  metrics = IPHONE_15,
}: {
  children: ReactNode;
  metrics?: Metrics;
}) {
  return <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>;
}

/** What the root layout provides to every screen: safe-area insets and the theme. */
export function TestShell({
  children,
  scheme = 'light',
  metrics = IPHONE_15,
}: {
  children: ReactNode;
  scheme?: ThemePreference;
  metrics?: Metrics;
}) {
  return (
    <TestSafeArea metrics={metrics}>
      <ThemeProvider initialPreference={scheme}>{children}</ThemeProvider>
    </TestSafeArea>
  );
}
