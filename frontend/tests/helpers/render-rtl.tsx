// T041: renders a component in the right-to-left pseudo-locale (`qps-rtl`), inside an RTL layout
// direction, so layout and copy problems show up in tests. Every screen test also renders here.
import { render, type RenderOptions } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';
import { I18nProvider } from '../../src/i18n/index.ts';
import { TestShell } from './safe-area.tsx';

export const RLO = String.fromCharCode(0x202e);
export const PDF = String.fromCharCode(0x202c);

function RtlProviders({ children }: { children: ReactNode }) {
  return (
    <TestShell>
      <I18nProvider locale="qps-rtl">
        <View testID="rtl-root" style={{ direction: 'rtl', flex: 1 }}>
          {children}
        </View>
      </I18nProvider>
    </TestShell>
  );
}

export async function renderRtl(ui: ReactElement, options?: RenderOptions) {
  return render(ui, { wrapper: RtlProviders, ...options });
}

/** The pseudo-RTL form of an English message with no arguments, for text queries. */
export const pseudo = (english: string) => `${RLO}${english}${PDF}`;
