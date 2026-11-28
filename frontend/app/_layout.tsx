// The root layout (T038): interface language, the engine self-check (T156), then the database.
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import { DbGate } from '../src/db/DbGate.tsx';
import { I18nProvider, pickLocale } from '../src/i18n/index.ts';
import { EngineGate } from '../src/lesson/EngineGate.tsx';

const locale = pickLocale(getLocales().map((l) => l.languageTag));

export default function RootLayout() {
  return (
    <I18nProvider locale={locale}>
      <EngineGate>
        <DbGate>
          <Stack screenOptions={{ headerShown: false }} />
        </DbGate>
      </EngineGate>
    </I18nProvider>
  );
}
