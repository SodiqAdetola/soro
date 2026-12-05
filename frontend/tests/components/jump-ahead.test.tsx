// T287: the jump-ahead entry, test and result (FR-102). Offered at the start of each section after
// the first, even while the section is locked, only while an earlier unit is incomplete. The test
// has no word hints or "new" markers; a pass shows one result screen listing the units marked
// complete (no milestone cards); not passed and no result are neutral.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { JumpResult } from '../../app/lesson/jump-result.tsx';
import { finishJumpAhead } from '../../src/lesson/jump-ahead.ts';
import { readProgress, recordCompletion } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { fixtureOutline } from '../helpers/packs.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
beforeEach(() => jest.clearAllMocks());
const outline = fixtureOutline(fixture);
const ids = (n: number, prefix = 'j1b.e') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('the jump-ahead entry (T287)', () => {
  it.each(['light', 'dark'] as const)(
    'is offered on the locked second section, not the first (%s)',
    async (scheme) => {
      const s = await renderScreen(<CourseScreen />, { ...(await installedContent()), scheme });
      const entry = await screen.findByTestId('jump-a1b');
      expect(within(entry).getByText('Already know this?')).toBeTruthy();
      expect(
        within(entry).getByText('Take a 20-question test. Pass it to skip ahead to this section.'),
      ).toBeTruthy();
      expect(screen.queryByTestId('jump-a1')).toBeNull();
      expect(screen.getByTestId('lesson-l5').props.accessibilityState.disabled).toBe(true);
      await fireEvent.press(within(entry).getByRole('button', { name: 'Take the test' }));
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/lesson/[lessonId]',
        params: { lessonId: 'j1b' },
      });
      expectAccessible(s);
    },
  );

  it('is hidden once every earlier unit is complete', async () => {
    const c = await installedContent();
    for (const l of ['l1', 'l2', 'l3', 'r1', 'l4', 'r2']) await recordCompletion(c.db, outline, l);
    await renderScreen(<CourseScreen />, c);
    await screen.findByTestId('section-a1b');
    expect(screen.queryByTestId('jump-a1b')).toBeNull();
  });
});

describe('the jump-ahead test (T287)', () => {
  it('presents 20 questions with no hints or "new" markers, under a "Jump-ahead test" header', async () => {
    await renderScreen(<LessonRunner lessonId="j1b" />, await installedContent(['j1b']));
    expect(await screen.findByTestId('jump-header')).toBeTruthy();
    expect(screen.getByText('0 of 20')).toBeTruthy();
    expect(screen.queryByText('New')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guidebook' })).toBeNull();
  });
});

describe('finishing a jump-ahead test (T287)', () => {
  it('17 of 20 passes: the earlier units are complete, the section unlocks, the test is not a completion', async () => {
    const c = await installedContent([]);
    const r = await finishJumpAhead(c.db, outline, 'j1b', {
      answered: ids(17),
      missed: ids(3, 'w'),
    });
    expect(r).toMatchObject({ result: 'passed', completedUnits: ['u1', 'u2'] });
    const p = await readProgress(c.db);
    expect(p.unlocked.has('l5')).toBe(true);
    expect(p.completed.has('j1b')).toBe(false);
  });

  it('16 of 20 does not pass, and changes no progress', async () => {
    const c = await installedContent([]);
    const r = await finishJumpAhead(c.db, outline, 'j1b', {
      answered: ids(16),
      missed: ids(4, 'w'),
    });
    expect(r).toMatchObject({ result: 'notPassed', correct: 16, answered: 20, needed: 17 });
    expect((await readProgress(c.db)).completed.size).toBe(0);
  });
});

describe('the jump-ahead result (T287)', () => {
  it('a pass lists the units marked complete and starts the section, with no milestone card', async () => {
    const s = await renderScreen(
      <JumpResult lessonId="j1b" result="passed" units={['u1', 'u2']} />,
      await installedContent(['j1b']),
    );
    expect(await screen.findByText("You've skipped ahead")).toBeTruthy();
    expect(await screen.findByTestId('jump-unit-u1')).toBeTruthy();
    expect(screen.getByTestId('jump-unit-u2')).toBeTruthy();
    expect(screen.queryByTestId('milestone')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Start the section' }));
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/lesson/[lessonId]',
      params: { lessonId: 'l5' },
    });
    expectAccessible(s);
  });

  it.each([
    [
      'notPassed',
      'Not this time',
      'You answered 16 of 20 correctly. Passing needs 17. Your progress hasn’t changed.',
    ],
    [
      'noResult',
      'No result this time',
      'Too few questions were answered to give a result. Your progress hasn’t changed.',
    ],
  ] as const)(
    '%s is neutral, with Try again and Back to the course',
    async (result, title, body) => {
      await renderScreen(
        <JumpResult lessonId="j1b" result={result} correct={16} answered={20} needed={17} />,
        await installedContent(['j1b']),
      );
      expect(await screen.findByText(title)).toBeTruthy();
      expect(screen.getByText(body.replace('’', "'"))).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Back to the course' })).toBeTruthy();
    },
  );

  it('works right to left', async () => {
    await renderScreen(<JumpResult lessonId="j1b" result="noResult" />, {
      ...(await installedContent(['j1b'])),
      locale: 'qps-rtl',
    });
    expect(await screen.findByText(pseudo('No result this time'))).toBeTruthy();
  });
});
