// Renders a component with the app's providers, in English. Uses RNTL's `wrapper` so that
// `rerender` keeps the providers.
import { render, type RenderOptions } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { I18nProvider, type Locale } from '../../src/i18n/index.ts';
import type { ThemeId } from '../../src/ui/theme.tsx';
import { TestShell } from './safe-area.tsx';

export function providers(locale: Locale, scheme: ThemeId = 'light') {
  return function Providers({ children }: { children: ReactNode }) {
    return (
      <TestShell scheme={scheme}>
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </TestShell>
    );
  };
}

export async function renderWithProviders(
  ui: ReactElement,
  {
    locale = 'en',
    scheme = 'light',
    ...options
  }: RenderOptions & { locale?: Locale; scheme?: ThemeId } = {},
) {
  return render(ui, { wrapper: providers(locale, scheme), ...options });
}
