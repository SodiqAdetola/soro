// T218: the Appearance setting (FR-075; US1 scenario 12). System, Light or Dark, stored in the
// device `settings` table under `theme` (data-model.md), restored on start and applied at once.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { DbProvider } from '../../src/db/context.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { I18nProvider } from '../../src/i18n/index.ts';
import { APPEARANCE_SECTION, ThemePreferenceLoader } from '../../src/settings/Appearance.tsx';
import { SETTINGS_SECTIONS } from '../../src/settings/registry.ts';
import { getSetting, setSetting } from '../../src/settings/store.ts';
import { syncOnce } from '../../src/sync/client.ts';
import { colors } from '../../src/ui/theme.generated.ts';
import { THEME_SETTING_KEY, useTheme } from '../../src/ui/theme.tsx';
import { expectAccessible } from '../helpers/a11y.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { TestShell } from '../helpers/safe-area.tsx';

// The Account section (T097) navigates with expo-router, which needs a navigator.
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

function SchemeProbe() {
  const { scheme, color } = useTheme();
  return (
    <Text testID="scheme" style={{ color: color.bg }}>
      {scheme}
    </Text>
  );
}

async function setup(db: Db) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell>
      <DbProvider db={db}>
        <I18nProvider locale="en">
          <ThemePreferenceLoader />
          {children}
          <SchemeProbe />
        </I18nProvider>
      </DbProvider>
    </TestShell>
  );
  return render(<SettingsScreen sections={[APPEARANCE_SECTION]} />, { wrapper });
}

async function freshDb() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

const radio = (name: string) => screen.getByRole('radio', { name });

describe('Appearance setting', () => {
  it('is registered first in the settings shell', () => {
    expect(SETTINGS_SECTIONS[0]).toBe(APPEARANCE_SECTION);
    expect(Math.min(...SETTINGS_SECTIONS.map((s) => s.order))).toBe(APPEARANCE_SECTION.order);
  });

  it('offers System, Light and Dark as a labelled radio group, System by default', async () => {
    const s = await setup(await freshDb());
    // The group is not itself an accessibility element (that would hide its radios), so RNTL's
    // role query cannot see it; check its role and label directly.
    const group = await screen.findByTestId('appearance');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(group.props.accessibilityLabel).toBe('Theme');
    await waitFor(() => expect(radio('System').props.accessibilityState.checked).toBe(true));
    expect(radio('Light').props.accessibilityState.checked).toBe(false);
    expect(radio('Dark').props.accessibilityState.checked).toBe(false);
    expect(screen.getByRole('header', { name: 'Appearance' })).toBeTruthy();
    expectAccessible(s);
  });

  it('applies a choice at once and stores it under `theme`', async () => {
    const db = await freshDb();
    await setup(db);
    await waitFor(() => expect(radio('System').props.accessibilityState.checked).toBe(true));
    expect(screen.getByTestId('scheme').props.children).toBe('light');

    await fireEvent.press(radio('Dark'));
    expect(screen.getByTestId('scheme').props.children).toBe('dark');
    expect(screen.getByTestId('scheme').props.style.color).toBe(colors.dark.bg);
    expect(radio('Dark').props.accessibilityState.checked).toBe(true);
    await waitFor(async () => expect(await getSetting(db, THEME_SETTING_KEY, '')).toBe('dark'));

    await fireEvent.press(radio('System'));
    expect(screen.getByTestId('scheme').props.children).toBe('light');
    await waitFor(async () => expect(await getSetting(db, THEME_SETTING_KEY, '')).toBe('system'));
  });

  it('restores the stored choice on start', async () => {
    const db = await freshDb();
    await setSetting(db, THEME_SETTING_KEY, 'dark');
    await setup(db);
    await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('dark'));
    expect(radio('Dark').props.accessibilityState.checked).toBe(true);
  });

  it('reads an unknown stored value as System', async () => {
    const db = await freshDb();
    await setSetting(db, THEME_SETTING_KEY, 'sepia');
    await setup(db);
    await waitFor(() => expect(radio('System').props.accessibilityState.checked).toBe(true));
    expect(screen.getByTestId('scheme').props.children).toBe('light');
  });

  it('applies a theme chosen on another device as soon as it is pulled, with no restart (T101)', async () => {
    const db = await freshDb();
    await setup(db);
    await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('light'));
    await syncOnce(db, {
      push: async () => ({ appliedOpIds: [], serverHlc: '000000000000099.00000.server' }),
      pull: async () => ({
        completions: [],
        unlocks: [],
        attempts: [],
        settings: [{ key: THEME_SETTING_KEY, value: 'dark', hlc: '000000000000050.00000.other' }],
        itemOutcomes: [],
        serverHlc: '000000000000099.00000.server',
      }),
    });
    await waitFor(() => expect(screen.getByTestId('scheme').props.children).toBe('dark'));
    expect(radio('Dark').props.accessibilityState.checked).toBe(true);
  });
});
