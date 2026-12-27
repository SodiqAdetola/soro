// T081: the downloads screen (FR-034, FR-039, FR-059; design system, FR-077 and FR-078). It shows
// the size before download, marks downloaded lessons "Available offline" in words and an icon,
// deletes a download without touching progress, and explains why a download could not start.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { DownloadsScreen, type DownloadsSource } from '../../app/downloads/index.tsx';
import { LESSONS_SECTION } from '../../src/settings/Lessons.tsx';
import { SETTINGS_SECTIONS } from '../../src/settings/registry.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { back: jest.fn(), push: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const target = { packId: 'c.u1.l2', packVersion: 1, totalBytes: 1_260_000 };

function fakeSource(over: Partial<DownloadsSource> = {}) {
  const rows = [
    { packId: 'c.u1.l1', lessonId: 'l1', unit: 1, order: 1, installed: true, bytes: 900_000 },
    {
      packId: 'c.u1.l2',
      lessonId: 'l2',
      unit: 1,
      order: 2,
      installed: false,
      bytes: 1_260_000,
      target,
    },
    { packId: 'c.u1.l3', lessonId: 'l3', unit: 1, order: 3, installed: false, bytes: 0 },
  ];
  const source: DownloadsSource & { removed: string[]; downloaded: string[] } = {
    removed: [],
    downloaded: [],
    async list() {
      return rows.map((r) => ({
        ...r,
        installed:
          (r.installed || source.downloaded.includes(r.packId)) &&
          !source.removed.includes(r.packId),
      }));
    },
    async download(t, onProgress) {
      onProgress?.(t.totalBytes / 2, t.totalBytes);
      source.downloaded.push(t.packId);
      return { ok: true };
    },
    async remove(packId) {
      source.removed.push(packId);
    },
    ...over,
  };
  return source;
}

async function show(
  source: DownloadsSource,
  opts: { locale?: 'en' | 'qps-rtl'; scheme?: 'light' | 'dark' } = {},
) {
  const { db, env } = await installedContent([]);
  await renderScreen(<DownloadsScreen source={source} />, { db, env, ...opts });
  await screen.findByText(opts.locale === 'qps-rtl' ? pseudo('Downloads') : 'Downloads');
}

it('shows each lesson with its size before download, and downloaded ones as available offline', async () => {
  await show(fakeSource());
  expect(screen.getByText('Available offline')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Download Unit 1 · Lesson 2, 1.3 MB' })).toBeTruthy();
  expect(screen.getByText('Download (1.3 MB)')).toBeTruthy();
  expect(screen.getByText('Connect to the internet to download this lesson.')).toBeTruthy();
  expectAccessible(screen);
});

it('downloads a lesson and then shows it as available offline', async () => {
  const source = fakeSource();
  await show(source);
  await fireEvent.press(screen.getByRole('button', { name: 'Download Unit 1 · Lesson 2, 1.3 MB' }));
  await waitFor(() => expect(screen.getAllByText('Available offline')).toHaveLength(2));
  expect(source.downloaded).toEqual(['c.u1.l2']);
});

it('deletes a download (progress is kept by the pack manager, FR-039)', async () => {
  const source = fakeSource();
  await show(source);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete download, Unit 1 · Lesson 1' }));
  await waitFor(() => expect(screen.queryByText('Available offline')).toBeNull());
  expect(source.removed).toEqual(['c.u1.l1']);
});

it("asks before deleting a completed unit's lesson, saying reviews use it (T296; FR-105)", async () => {
  const source = fakeSource({
    list: async () => [
      {
        packId: 'c.u1.l1',
        lessonId: 'l1',
        unit: 1,
        order: 1,
        installed: !source.removed.includes('c.u1.l1'),
        bytes: 900_000,
        completedUnit: true,
      },
    ],
  });
  await show(source);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete download, Unit 1 · Lesson 1' }));
  expect(
    screen.getByText(
      'Reviews use this lesson. If you delete it, they leave it out until you download it again.',
    ),
  ).toBeTruthy();
  expect(source.removed).toEqual([]);
  // Keep: nothing is deleted.
  await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
  expect(source.removed).toEqual([]);
  // Delete anyway.
  await fireEvent.press(screen.getByRole('button', { name: 'Delete download, Unit 1 · Lesson 1' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete anyway' }));
  await waitFor(() => expect(source.removed).toEqual(['c.u1.l1']));
  expectAccessible(screen);
});

it.each([
  [
    'WIFI_REQUIRED',
    'Connect to Wi-Fi to download, or turn off “Download on Wi-Fi only” in Settings.',
  ],
  ['STORAGE_FULL', 'There isn’t enough storage on this device. Free some space and try again.'],
  ['NETWORK', 'The download stopped. Try again and it will continue where it left off.'],
] as const)('explains a %s failure', async (error, message) => {
  await show(fakeSource({ download: async () => ({ ok: false, error }) }));
  await fireEvent.press(screen.getByRole('button', { name: 'Download Unit 1 · Lesson 2, 1.3 MB' }));
  expect(await screen.findByText(message)).toBeTruthy();
});

it('renders in the dark theme and right to left', async () => {
  await show(fakeSource(), { scheme: 'dark' });
  expect(screen.getByText('Available offline')).toBeTruthy();
  screen.unmount();
  await show(fakeSource(), { locale: 'qps-rtl' });
  expect(screen.getByText(pseudo('Available offline'))).toBeTruthy();
});

it('is reached from the Lessons group in Settings, beside the Wi-Fi only switch (T229)', async () => {
  expect(SETTINGS_SECTIONS).toContain(LESSONS_SECTION);
  await renderScreen(<SettingsScreen sections={[LESSONS_SECTION]} />, await installedContent());
  expect(screen.getByRole('header', { name: 'Lessons' })).toBeTruthy();
  expect(
    await screen.findByRole('switch', { name: 'Download on Wi-Fi only, Saves your mobile data' }),
  ).toBeTruthy();
  await fireEvent.press(
    screen.getByRole('button', { name: 'Downloads, Lessons saved on this phone' }),
  );
  expect(mockRouter.push).toHaveBeenCalledWith('/downloads');
  expect(
    screen.getAllByTestId('settings-row-chevron', { includeHiddenElements: true }),
  ).toHaveLength(1);
});

it('has a header with Back and the title, and no second heading', async () => {
  await show(fakeSource());
  expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual(['Downloads']);
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(mockRouter.back).toHaveBeenCalled();
});
