// T220, T222, T229: every screen respects the safe area (FR-076, SC-027) and renders in both
// themes; the tab screens leave the bottom inset to the TabBar, which pads it (navigation-ui);
// a theme change restyles a lesson in place, keeping its state (FR-075, SC-028). Metrics are an
// iPhone 15's: 59 pt top (Dynamic Island), 34 pt bottom (home indicator).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { LessonComplete } from '../../app/lesson/complete.tsx';
import { DownloadsScreen } from '../../app/downloads/index.tsx';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { DbGate } from '../../src/db/DbGate.tsx';
import { EngineUnavailable } from '../../src/lesson/EngineGate.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { colors, space } from '../../src/ui/theme.generated.ts';
import { useThemePreference, type ThemePreference } from '../../src/ui/theme.tsx';
import { renderWithProviders } from '../helpers/render.tsx';
import { IPHONE_15, TestShell } from '../helpers/safe-area.tsx';
import { installedContent, renderScreen, resumeAt } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;
const { top, bottom } = IPHONE_15.insets;
const THEMES = ['light', 'dark'] as const;

describe('Screen', () => {
  it('pads every edge by its inset by default', async () => {
    await render(
      <TestShell>
        <Screen testID="s">
          <Text>x</Text>
        </Screen>
      </TestShell>,
    );
    expect(flat(screen.getByTestId('s').props.style)).toMatchObject({
      paddingTop: top,
      paddingBottom: bottom,
      paddingLeft: 0,
      paddingRight: 0,
    });
  });

  it('leaves an edge it does not own to the screen', async () => {
    await render(
      <TestShell>
        <Screen testID="s" edges={['top', 'left', 'right']}>
          <Text>x</Text>
        </Screen>
      </TestShell>,
    );
    expect(flat(screen.getByTestId('s').props.style)).toMatchObject({
      paddingTop: top,
      paddingBottom: 0,
    });
  });

  it('pads a landscape-style side inset too', async () => {
    const metrics = { ...IPHONE_15, insets: { top: 0, bottom: 21, left: 59, right: 59 } };
    await render(
      <TestShell metrics={metrics}>
        <Screen testID="s">
          <Text>x</Text>
        </Screen>
      </TestShell>,
    );
    expect(flat(screen.getByTestId('s').props.style)).toMatchObject({
      paddingLeft: 59,
      paddingRight: 59,
    });
  });
});

type Case = {
  name: string;
  testID: string;
  ui: () => ReactElement;
  withContent: boolean;
  /** A tab screen: the TabBar below it owns the bottom edge. */
  tab?: boolean;
};
const CASES: Case[] = [
  {
    name: 'course',
    testID: 'course-screen',
    ui: () => <CourseScreen />,
    withContent: true,
    tab: true,
  },
  {
    name: 'settings',
    testID: 'settings-screen',
    ui: () => <SettingsScreen />,
    withContent: true,
    tab: true,
  },
  {
    name: 'downloads',
    testID: 'downloads-screen',
    ui: () => <DownloadsScreen />,
    withContent: true,
  },
  {
    name: 'lesson complete',
    testID: 'complete-screen',
    ui: () => <LessonComplete lessonId="l1" />,
    withContent: true,
  },
  {
    name: 'database error',
    testID: 'db-gate-screen',
    ui: () => (
      <DbGate open={async () => Promise.reject(new Error('disk'))}>
        <Text>never</Text>
      </DbGate>
    ),
    withContent: false,
  },
  {
    name: 'engine unavailable',
    testID: 'engine-unavailable-screen',
    ui: () => <EngineUnavailable />,
    withContent: false,
  },
];

describe.each(THEMES)('every screen in the %s theme', (scheme) => {
  it.each(CASES)(
    '$name stays inside the safe area, on bg',
    async ({ testID, ui, withContent, tab }) => {
      if (withContent) await renderScreen(ui(), { ...(await installedContent()), scheme });
      else await renderWithProviders(ui(), { scheme });
      const root = await screen.findByTestId(testID);
      expect(flat(root.props.style)).toMatchObject({
        paddingTop: top,
        paddingBottom: tab ? 0 : bottom,
        backgroundColor: colors[scheme].bg,
      });
    },
  );

  it('the lesson runner keeps content clear of both insets, with the bottom bar padding the home indicator', async () => {
    await renderScreen(<LessonRunner lessonId="l1" />, { ...(await installedContent()), scheme });
    await screen.findByRole('button', { name: 'Check' });
    const root = screen.getByTestId('lesson-screen');
    // The top is padded by the screen; the bottom is left to the bottom bar, whose background
    // runs under the home indicator and whose content is padded by it.
    expect(flat(root.props.style)).toMatchObject({ paddingTop: top, paddingBottom: 0 });
    let bar = screen.getByRole('button', { name: 'Check' }).parent;
    while (bar && flat(bar.props.style)?.borderTopWidth === undefined) bar = bar.parent;
    expect(flat(bar!.props.style)).toMatchObject({
      paddingBottom: space[4] + bottom,
      backgroundColor: colors[scheme].bg,
    });
  });
});

describe('the feedback panel', () => {
  it('runs under the home indicator and pads its content by the inset', async () => {
    const c = await installedContent();
    await resumeAt(c.db, 'l1', 'l1.e01'); // the word bank
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    await fireEvent.press(screen.getAllByRole('button', { name: /^Add / })[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    const panel = await screen.findByTestId('feedback');
    expect(flat(panel.props.style).paddingBottom).toBe(space[6] + bottom);
  });
});

describe('a theme change mid-lesson (SC-028)', () => {
  let setPreference: ((p: ThemePreference) => void) | undefined;
  function Grab() {
    setPreference = useThemePreference().setPreference;
    return null;
  }

  it('restyles in place and keeps the exercise and the answer so far', async () => {
    const c = await installedContent();
    const { done, total } = await resumeAt(c.db, 'l1', 'l1.e01'); // the word bank
    await renderScreen(
      <>
        <Grab />
        <LessonRunner lessonId="l1" />
      </>,
      c,
    );
    await screen.findByRole('button', { name: 'Check' });
    const first = screen.getAllByRole('button', { name: /^Add / })[0]!;
    const word = String(first.props.accessibilityLabel).replace(/^Add /, '');
    await fireEvent.press(first);
    expect(screen.getByRole('button', { name: `Remove ${word}` })).toBeTruthy();
    expect(flat(screen.getByTestId('lesson-screen').props.style).backgroundColor).toBe(
      colors.light.bg,
    );

    await act(async () => setPreference!('dark'));

    expect(flat(screen.getByTestId('lesson-screen').props.style).backgroundColor).toBe(
      colors.dark.bg,
    );
    expect(screen.getByRole('button', { name: `Remove ${word}` })).toBeTruthy();
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `${done} of ${total}`,
    });
  });
});
