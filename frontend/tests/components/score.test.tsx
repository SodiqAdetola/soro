// T285: the Soro Score on the course screen (FR-100; README "ScoreChip"). From completions and the
// outline, offline: a unit counts once its review node is complete. Plain information, no reward.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { recordCompletion } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { fixtureOutline } from '../helpers/packs.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const outline = fixtureOutline(fixture);

describe('ScoreChip on the course screen (T285)', () => {
  it.each(['light', 'dark'] as const)(
    'starts at 0 · A1 and counts a unit once its review node is complete (%s)',
    async (scheme) => {
      const c = await installedContent();
      for (const l of ['l1', 'l2', 'l3']) await recordCompletion(c.db, outline, l);
      const s = await renderScreen(<CourseScreen />, { ...c, scheme });
      expect((await screen.findByTestId('score')).props.accessibilityLabel).toBe(
        'Soro Score 0, level A1',
      );
      await screen.unmount();
      await recordCompletion(c.db, outline, 'r1');
      await renderScreen(<CourseScreen />, { ...c, scheme });
      expect((await screen.findByTestId('score')).props.accessibilityLabel).toBe(
        'Soro Score 10, level A1',
      );
      expectAccessible(screen as never);
      void s;
    },
  );

  it('explains the score when tapped: it never goes down and is not a certificate', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    await fireEvent.press(await screen.findByTestId('score'));
    const sheet = await screen.findByTestId('score-sheet');
    expect(within(sheet).getByText(/never goes down/)).toBeTruthy();
    expect(within(sheet).getByText(/not a certificate/)).toBeTruthy();
    expect(within(sheet).queryByText(/!/)).toBeNull();
  });

  it('works right to left', async () => {
    await renderScreen(<CourseScreen />, { ...(await installedContent()), locale: 'qps-rtl' });
    expect(await screen.findByText(pseudo('Score ') + '0')).toBeTruthy();
  });
});
