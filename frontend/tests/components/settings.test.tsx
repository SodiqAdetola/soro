// T045, T230: the settings screen shell: sections render in order as SettingsGroups, footers
// sit below all the groups, values persist, RTL and a11y.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { DbProvider } from '../../src/db/context.tsx';
import { I18nProvider } from '../../src/i18n/index.ts';
import type { SettingsSection } from '../../src/settings/registry.ts';
import { SettingsToggle } from '../../src/settings/SettingsToggle.tsx';
import { Button } from '../../src/ui/Button.tsx';
import { SettingsGroup } from '../../src/ui/SettingsGroup.tsx';
import { getSetting } from '../../src/settings/store.ts';
import { expectAccessible, type HostNode } from '../helpers/a11y.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { TestShell } from '../helpers/safe-area.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

// The Account section (T097) navigates with expo-router, which needs a navigator.
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

const sections: SettingsSection[] = [
  {
    id: 'second',
    order: 20,
    titleKey: 'common.home.title',
    Component: ({ title, testID }) => (
      <SettingsGroup title={title} testID={testID}>
        <SettingsToggle settingKey="test.b" label="Option B" defaultValue={true} />
      </SettingsGroup>
    ),
    Footer: () => <Button label="Footer action" variant="destructive" onPress={() => {}} />,
  },
  {
    id: 'first',
    order: 10,
    titleKey: 'common.appName',
    Component: ({ title, testID }) => (
      <SettingsGroup title={title} testID={testID}>
        <SettingsToggle settingKey="test.a" label="Option A" defaultValue={false} />
      </SettingsGroup>
    ),
  },
];

async function setup(db: Db, ui = <SettingsScreen sections={sections} />) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell>
      <DbProvider db={db}>
        <I18nProvider locale="en">{children}</I18nProvider>
      </DbProvider>
    </TestShell>
  );
  await render(ui, { wrapper });
}

async function freshDb() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

describe('SettingsScreen', () => {
  it('shows an empty state when no section is registered', async () => {
    await setup(await freshDb(), <SettingsScreen sections={[]} />);
    expect(screen.getByRole('header', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByText('There are no settings yet.')).toBeTruthy();
  });

  it('renders sections in order, each with a heading', async () => {
    await setup(await freshDb());
    const ids = screen.getAllByTestId(/^settings-section-/).map((n) => n.props.testID);
    expect(ids).toEqual(['settings-section-first', 'settings-section-second']);
    expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual([
      'Settings',
      'Soro',
      'Soro',
    ]);
  });

  it('shows section footers below all the groups', async () => {
    await setup(await freshDb());
    const footer = screen.getByRole('button', { name: 'Footer action' });
    const groups = screen.getAllByTestId(/^settings-section-/);
    // The footer is not inside any group, and comes after the last one.
    for (const g of groups)
      expect(within(g).queryByRole('button', { name: 'Footer action' })).toBeNull();
    // Host nodes in document order: every group, then the footer.
    const order = (screen as unknown as { container: HostNode }).container.queryAll(
      (n) => String(n.props.testID ?? '').startsWith('settings-section-') || n === footer,
    );
    expect(order.at(-1)).toBe(footer);
    expect(order).toHaveLength(groups.length + 1);
  });

  it('reads defaults, and persists a change to the settings table', async () => {
    const db = await freshDb();
    await setup(db);
    const a = await screen.findByRole('switch', { name: 'Option A' });
    await waitFor(() => expect(a.props.value).toBe(false));
    await fireEvent(a, 'valueChange', true);
    expect(await getSetting(db, 'test.a', false)).toBe(true);
  });

  it('shows a persisted value after re-opening the screen', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('test.b', 'false')");
    await setup(db);
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Option B' }).props.value).toBe(false),
    );
  });

  it('passes the accessibility check', async () => {
    await setup(await freshDb());
    await screen.findByRole('switch', { name: 'Option A' });
    expectAccessible(screen);
  });

  it('renders in the RTL pseudo-locale', async () => {
    const db = await freshDb();
    await renderRtl(
      <DbProvider db={db}>
        <SettingsScreen sections={[]} />
      </DbProvider>,
    );
    expect(screen.getByText(pseudo('Settings'))).toBeTruthy();
    expect(screen.getByText(pseudo('There are no settings yet.'))).toBeTruthy();
  });
});
