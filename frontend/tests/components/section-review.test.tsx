// T276: the section review node (FR-103). It covers every unit of its section, and the next
// section stays locked until it is complete. It is shown on the course path after the section's
// last unit.
import { screen } from '@testing-library/react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { selectReviewQueue } from '../../src/lesson/review.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { readProgress, recordCompletion, isUnlocked } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { fixtureOutline } from '../helpers/packs.ts';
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
const byId = new Map(fixture.exercises.map((e) => [e.exerciseId, e]));

describe('the section review node (T276)', () => {
  it('covers every unit of the section', async () => {
    const c = await installedContent(['sr1']);
    const [course] = await loadInstalledCourses({
      db: c.db,
      source: c.store,
      trustedKeys: c.env.trustedKeys,
    });
    const pack = course!.lessons.get('sr1')!.pack.lesson;
    const { queue } = await selectReviewQueue({
      db: c.db,
      course: course!,
      lesson: pack.lesson,
      pool: pack.exercises,
      poolLearningItems: pack.learningItems,
      playable: () => true,
    });
    expect(queue).toHaveLength(20);
    const practised = new Set(queue.flatMap((id) => byId.get(id)!.practises));
    expect(practised.has('li.wG')).toBe(true); // u2
    expect(
      ['li.wA', 'li.wB', 'li.wC', 'li.wD', 'li.wE', 'li.wF'].some((i) => practised.has(i)),
    ).toBe(true); // u1
  });

  it('keeps the next section locked until it is complete', async () => {
    const c = await installedContent(['l1']);
    for (const l of ['l1', 'l2', 'l3', 'r1', 'l4', 'r2']) await recordCompletion(c.db, outline, l);
    let p = await readProgress(c.db);
    expect(isUnlocked(outline, p, 'sr1')).toBe(true);
    expect(isUnlocked(outline, p, 'l5')).toBe(false);
    await recordCompletion(c.db, outline, 'sr1');
    p = await readProgress(c.db);
    expect(isUnlocked(outline, p, 'l5')).toBe(true);
  });

  it.each([undefined, 'dark'] as const)(
    'is shown after the last unit, with review nodes captioned (theme %s)',
    async (theme) => {
      const c = await installedContent(['l1', 'r1', 'sr1']);
      const s = await renderScreen(<CourseScreen />, { ...c, ...(theme ? { scheme: theme } : {}) });
      expect((await screen.findByTestId('lesson-r1')).props.accessibilityLabel).toBe(
        'Unit review, Locked',
      );
      expect(screen.getByTestId('lesson-sr1').props.accessibilityLabel).toBe(
        'Section review, Locked',
      );
      // Lesson numbers count core lessons only: u2's first lesson is Lesson 4.
      expect(screen.getByTestId('lesson-l4').props.accessibilityLabel).toMatch(/^Lesson 4,/);
      expectAccessible(s);
    },
  );
});
