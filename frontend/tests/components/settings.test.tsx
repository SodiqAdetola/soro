// T045, T230: the settings screen shell: sections render in order as SettingsGroups, footers
// sit below all the groups, values persist, RTL and a11y. T109: the Lessons group's listening
// switch (FR-028).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { DbProvider } from '../../src/db/context.tsx';
import { I18nProvider } from '../../src/i18n/index.ts';
import {
  AUTOPLAY_AUDIO_SETTING_KEY,
  CANT_USE_AUDIO_SETTING_KEY,
  LESSONS_SECTION,
  LISTENING_SETTING_KEY,
} from '../../src/settings/Lessons.tsx';
import type { SettingsSection } from '../../src/settings/registry.ts';
import { SettingsToggle } from '../../src/settings/SettingsToggle.tsx';
import { Button } from '../../src/ui/Button.tsx';
import { SettingsGroup } from '../../src/ui/SettingsGroup.tsx';
import { getSetting } from '../../src/settings/store.ts';
import { expectAccessible, type HostNode } from '../helpers/a11y.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { TestShell } from '../helpers/safe-area.tsx';
import { installedContent, renderScreen } from '../helpers/screen.tsx';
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

async function setup(
  db: Db,
  ui = <SettingsScreen sections={sections} />,
  scheme: 'light' | 'dark' = 'light',
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell scheme={scheme}>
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

describe('Lessons group: listening and "I can\'t use audio" switches (T109; FR-028, FR-032)', () => {
  const lessons = <SettingsScreen sections={[LESSONS_SECTION]} />;

  it('is on by default, with its description, in the Lessons group', async () => {
    await setup(await freshDb(), lessons);
    const group = screen.getByTestId('settings-section-lessons');
    const sw = await within(group).findByRole('switch', {
      name: 'Listening exercises, Type or tap what you hear',
    });
    await waitFor(() => expect(sw.props.value).toBe(true));
    // The row's text is hidden from screen readers: the switch carries the label.
    expect(
      within(group).getByText('Listening exercises', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('turns listening off and on, persisted as the `listening` setting with a sync op', async () => {
    const db = await freshDb();
    await setup(db, lessons);
    const sw = await screen.findByRole('switch', { name: /^Listening exercises/ });
    await waitFor(() => expect(sw.props.value).toBe(true));
    await fireEvent(sw, 'valueChange', false);
    expect(await getSetting(db, LISTENING_SETTING_KEY, true)).toBe(false);
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op))).toContainEqual(
      expect.objectContaining({ kind: 'putSetting', key: 'listening', value: false }),
    );
    await fireEvent(sw, 'valueChange', true);
    expect(await getSetting(db, LISTENING_SETTING_KEY, false)).toBe(true);
  });

  it('hides the listening switch when every installed course has no audio (T234)', async () => {
    const none = await installedContent(['l1'], undefined, { audio: false });
    await renderScreen(lessons, none);
    await screen.findByRole('switch', { name: /^Autoplay audio/ });
    await waitFor(() =>
      expect(screen.queryByRole('switch', { name: /^Listening exercises/ })).toBeNull(),
    );
    // A course with audio shows it.
    const some = await installedContent(['l1']);
    await renderScreen(lessons, some);
    expect(await screen.findByRole('switch', { name: /^Listening exercises/ })).toBeTruthy();
  });

  it('shows listening turned off after re-opening the screen', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('listening', 'false')");
    await setup(db, lessons);
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /^Listening exercises/ }).props.value).toBe(false),
    );
  });

  it('passes the accessibility check, in both themes', async () => {
    await setup(await freshDb(), lessons);
    await screen.findByRole('switch', { name: /^Listening exercises/ });
    expectAccessible(screen);
  });

  it('renders in the dark theme', async () => {
    await setup(await freshDb(), lessons, 'dark');
    await screen.findByRole('switch', { name: /^Listening exercises/ });
    expectAccessible(screen);
  });

  it('has an "I can\'t use audio" switch, off by default, persisted as `cantUseAudio`', async () => {
    const db = await freshDb();
    await setup(db, lessons);
    const sw = await screen.findByRole('switch', {
      name: 'I can’t use audio, Shows a text version of listening exercises',
    });
    await waitFor(() => expect(sw.props.value).toBe(false));
    await fireEvent(sw, 'valueChange', true);
    expect(await getSetting(db, CANT_USE_AUDIO_SETTING_KEY, false)).toBe(true);
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op))).toContainEqual(
      expect.objectContaining({ kind: 'putSetting', key: 'cantUseAudio', value: true }),
    );
  });

  it('renders in the RTL pseudo-locale', async () => {
    const db = await freshDb();
    await renderRtl(<DbProvider db={db}>{lessons}</DbProvider>);
    expect(
      await screen.findByText(pseudo('Listening exercises'), { includeHiddenElements: true }),
    ).toBeTruthy();
  });
});

describe('Lessons group: speaking and microphone consent (T118; FR-024, FR-028)', () => {
  const lessons = <SettingsScreen sections={[LESSONS_SECTION]} />;

  it('has a speaking switch, on by default, persisted as `speaking` with a sync op', async () => {
    const db = await freshDb();
    await setup(db, lessons);
    const sw = await screen.findByRole('switch', {
      name: 'Speaking exercises, Say your answers out loud',
    });
    await waitFor(() => expect(sw.props.value).toBe(true));
    await fireEvent(sw, 'valueChange', false);
    expect(await getSetting(db, 'speaking', true)).toBe(false);
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op))).toContainEqual(
      expect.objectContaining({ kind: 'putSetting', key: 'speaking', value: false }),
    );
  });

  it('shows no consent row until consent is given', async () => {
    await setup(await freshDb(), lessons);
    await screen.findByRole('switch', { name: /^Speaking exercises/ });
    expect(screen.queryByTestId('settings-mic-consent')).toBeNull();
  });

  it('withdraws consent, on this device only: no sync op, and the row goes', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('micConsent', 'true')");
    await setup(db, lessons);
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Withdraw microphone consent' }),
    );
    expect(await getSetting(db, 'micConsent', true)).toBe(false);
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op).key)).not.toContain('micConsent');
    await waitFor(() => expect(screen.queryByTestId('settings-mic-consent')).toBeNull());
  });

  it.each(['light', 'dark'] as const)(
    'is accessible with consent given (%s theme)',
    async (scheme) => {
      const db = await freshDb();
      await db.runAsync("INSERT INTO settings (key, value) VALUES ('micConsent', 'true')");
      await setup(db, lessons, scheme);
      await screen.findByRole('button', { name: 'Withdraw microphone consent' });
      expectAccessible(screen);
    },
  );
});

describe('Lessons group: "Autoplay audio" (T237; FR-079)', () => {
  const lessons = <SettingsScreen sections={[LESSONS_SECTION]} />;
  const NAME = 'Autoplay audio, Plays each sentence when an exercise opens';

  it('is on by default, and turning it off is persisted as `autoplayAudio` with a sync op', async () => {
    const db = await freshDb();
    await setup(db, lessons);
    const group = screen.getByTestId('settings-section-lessons');
    const sw = await within(group).findByRole('switch', { name: NAME });
    await waitFor(() => expect(sw.props.value).toBe(true));
    await fireEvent(sw, 'valueChange', false);
    expect(await getSetting(db, AUTOPLAY_AUDIO_SETTING_KEY, true)).toBe(false);
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op))).toContainEqual(
      expect.objectContaining({ kind: 'putSetting', key: 'autoplayAudio', value: false }),
    );
  });

  it('shows autoplay turned off after re-opening the screen', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('autoplayAudio', 'false')");
    await setup(db, lessons);
    await waitFor(() => expect(screen.getByRole('switch', { name: NAME }).props.value).toBe(false));
  });

  it('passes the accessibility check in both themes, and renders in the RTL pseudo-locale', async () => {
    await setup(await freshDb(), lessons);
    await screen.findByRole('switch', { name: NAME });
    expectAccessible(screen);
    await setup(await freshDb(), lessons, 'dark');
    await screen.findByRole('switch', { name: NAME });
    expectAccessible(screen);
    await renderRtl(<DbProvider db={await freshDb()}>{lessons}</DbProvider>);
    expect(
      await screen.findByText(pseudo('Autoplay audio'), { includeHiddenElements: true }),
    ).toBeTruthy();
  });
});
