// T059: the course screen. Units in order; only the first lesson unlocked for a new learner;
// completing a lesson unlocks the next; completed lessons can be replayed (FR-005).
import { fireEvent, screen } from '@testing-library/react-native';
import { CourseScreen } from '../../app/course/index.tsx';
import { recordCompletion } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

beforeEach(() => jest.clearAllMocks());

const outline = { courseVersion: fixture.course.version, units: fixture.course.units };

describe('CourseScreen', () => {
  it('runs content preparation (the dev seed) before reading packs', async () => {
    const c = await installedContent();
    await renderScreen(<CourseScreen />, c);
    await screen.findByTestId('lesson-l1');
    expect(c.prepare).toHaveBeenCalledWith(c.db, c.store);
  });

  it('a new learner sees units in order with only the first lesson unlocked', async () => {
    const c = await installedContent();
    await renderScreen(<CourseScreen />, c);
    expect(await screen.findByRole('header', { name: 'Unit 1' })).toBeTruthy();
    const l1 = screen.getByTestId('lesson-l1');
    const l2 = screen.getByTestId('lesson-l2');
    expect(l1.props.accessibilityLabel).toBe('Lesson 1, Unlocked');
    expect(l1.props.accessibilityState.disabled).toBe(false);
    expect(l2.props.accessibilityLabel).toBe('Lesson 2, Locked');
    expect(l2.props.accessibilityState.disabled).toBe(true);
  });

  it('opens an unlocked lesson', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    await fireEvent.press(await screen.findByTestId('lesson-l1'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/lesson/[lessonId]',
      params: { lessonId: 'l1' },
    });
  });

  it('after completing lesson 1, it is completed (and replayable) and lesson 2 is unlocked', async () => {
    const c = await installedContent();
    await recordCompletion(c.db, outline, 'l1');
    await renderScreen(<CourseScreen />, c);
    const l1 = await screen.findByTestId('lesson-l1');
    expect(l1.props.accessibilityLabel).toBe('Lesson 1, Completed');
    expect(l1.props.accessibilityState.disabled).toBe(false);
    expect(screen.getByTestId('lesson-l2').props.accessibilityLabel).toBe('Lesson 2, Unlocked');
  });

  it('shows a lesson from the outline that is not on the device as not downloaded', async () => {
    const c = await installedContent(['l1']);
    await renderScreen(<CourseScreen />, c);
    const l2 = await screen.findByTestId('lesson-l2');
    expect(l2.props.accessibilityLabel).toBe('Lesson 2, Not downloaded');
    expect(l2.props.accessibilityState.disabled).toBe(true);
  });

  it('shows an empty state when no pack is installed', async () => {
    await renderScreen(<CourseScreen />, await installedContent([]));
    expect(await screen.findByText('No lessons yet')).toBeTruthy();
  });

  it('opens settings', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/settings');
  });

  it('is accessible and renders in RTL', async () => {
    const c = await installedContent();
    const s = await renderScreen(<CourseScreen />, { ...c, locale: 'qps-rtl' });
    expect(await screen.findByRole('header', { name: pseudo('Your course') })).toBeTruthy();
    await screen.findByTestId('lesson-l1');
    expectAccessible(s);
  });
});
