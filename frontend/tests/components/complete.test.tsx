// T063: the lesson completion screen. It writes completions and unlocks (grow-only), offers the
// next lesson, and its motion respects reduce-motion (FR-053).
import { loadAttempt } from '../../src/sync/local-progress.ts';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import { LessonComplete } from '../../app/lesson/complete.tsx';
import { readProgress } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

let reduceMotion = false;
beforeEach(() => {
  jest.clearAllMocks();
  reduceMotion = false;
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockImplementation(async () => reduceMotion);
});
afterEach(() => jest.restoreAllMocks());

describe('LessonComplete', () => {
  it('records the completion, unlocks the next lesson and offers it', async () => {
    const c = await installedContent();
    await c.db.runAsync(
      "INSERT INTO attempts (lesson_id, state) VALUES ('l1', '{\"session\":{}}')",
    );
    await renderScreen(<LessonComplete lessonId="l1" answered={12} />, c);
    expect(await screen.findByText('The next lesson is now unlocked.')).toBeTruthy();
    expect(screen.getByText('You answered 12 exercises.')).toBeTruthy();
    const p = await readProgress(c.db);
    expect([...p.completed]).toEqual(['l1']);
    expect([...p.unlocked]).toEqual(['l2']);
    // The finished attempt is cleared (kept as a synced tombstone, T080), so nothing resumes.
    expect(await loadAttempt(c.db, 'l1')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Next lesson' }));
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/lesson/[lessonId]',
      params: { lessonId: 'l2' },
    });
  });

  it('after the last lesson, says the course is finished and offers no next lesson', async () => {
    // sr2, the second section's review node, is the fixture course's last lesson (T271).
    const c = await installedContent(['l1', 'sr2']);
    await renderScreen(<LessonComplete lessonId="sr2" />, c);
    expect(await screen.findByText("You've finished every lesson in this course.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next lesson' })).toBeNull();
  });

  it('counts only the exercises answered, not skipped ones (decided 2026-11-29)', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonComplete lessonId="l3" answered={7} />, c);
    expect(await screen.findByText('You answered 7 exercises.')).toBeTruthy();
    expect(screen.queryByText(/You answered 10/)).toBeNull();
  });

  it('shows no count when every exercise was skipped, or none is given', async () => {
    const c = await installedContent();
    await renderScreen(<LessonComplete lessonId="l1" answered={0} />, c);
    await screen.findByText('The next lesson is now unlocked.');
    expect(screen.queryByText(/You answered/)).toBeNull();
    await screen.unmount();
    await renderScreen(<LessonComplete lessonId="l1" />, c);
    await screen.findByText('The next lesson is now unlocked.');
    expect(screen.queryByText(/You answered/)).toBeNull();
  });

  it('does not offer a next lesson that is not on the device', async () => {
    const c = await installedContent(['l1']);
    await renderScreen(<LessonComplete lessonId="l1" />, c);
    expect(await screen.findByText('The next lesson is now unlocked.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next lesson' })).toBeNull();
  });

  it('can be replayed, and replaying keeps the progress (FR-005)', async () => {
    const c = await installedContent();
    await renderScreen(<LessonComplete lessonId="l1" />, c);
    await fireEvent.press(await screen.findByRole('button', { name: 'Practise again' }));
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/lesson/[lessonId]',
      params: { lessonId: 'l1' },
    });
    await renderScreen(<LessonComplete lessonId="l1" />, c);
    await screen.findByText('The next lesson is now unlocked.');
    expect([...(await readProgress(c.db)).completed]).toEqual(['l1']);
  });

  it('animates the celebration when reduce-motion is off', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await renderScreen(<LessonComplete lessonId="l1" />, await installedContent());
    await waitFor(() => expect(timing).toHaveBeenCalled());
  });

  it('skips the motion when reduce-motion is on', async () => {
    reduceMotion = true;
    const timing = jest.spyOn(Animated, 'timing');
    const spring = jest.spyOn(Animated, 'spring');
    await renderScreen(<LessonComplete lessonId="l1" />, await installedContent());
    await screen.findByText('The next lesson is now unlocked.');
    expect(timing).not.toHaveBeenCalled();
    expect(spring).not.toHaveBeenCalled();
  });

  it('is accessible and renders in RTL', async () => {
    const c = await installedContent();
    const s = await renderScreen(<LessonComplete lessonId="l1" />, { ...c, locale: 'qps-rtl' });
    expect(await screen.findByRole('header', { name: pseudo('Lesson complete!') })).toBeTruthy();
    expectAccessible(s);
  });

  it('says "Review complete" after a review node (T276)', async () => {
    const c = await installedContent(['l1', 'r1']);
    await renderScreen(<LessonComplete lessonId="r1" />, c);
    expect(await screen.findByText('Review complete')).toBeTruthy();
  });
});
