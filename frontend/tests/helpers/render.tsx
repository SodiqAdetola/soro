// Renders a component with the app's providers, in English. Uses RNTL's `wrapper` so that
// `rerender` keeps the providers.
import { render, type RenderOptions } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { I18nProvider, type Locale } from '../../src/i18n/index.ts';

export function providers(locale: Locale) {
  return function Providers({ children }: { children: ReactNode }) {
    return <I18nProvider locale={locale}>{children}</I18nProvider>;
  };
}

export async function renderWithProviders(
  ui: ReactElement,
  { locale = 'en', ...options }: RenderOptions & { locale?: Locale } = {},
) {
  return render(ui, { wrapper: providers(locale), ...options });
}
