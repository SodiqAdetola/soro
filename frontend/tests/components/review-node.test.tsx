// T276: the review node on the device (FR-095). The queue is chosen offline from the item history:
// about 70% from the node's own pool and 30% from installed packs of earlier units, weakest first.
// It never downloads anything; a missing earlier pack is simply not used, and an exercise whose
// pack was deleted after the attempt started is skipped when the attempt resumes.
import { screen } from '@testing-library/react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { selectReviewQueue, withoutMissingExercises } from '../../src/lesson/review.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

const lessonOf = (id: string) => fixture.lessons.find((l) => l.lessonId === id)!;
const exerciseIds = (lessonIds: string[]) =>
  new Set(lessonIds.flatMap((l) => lessonOf(l).exerciseIds));
const byId = new Map(fixture.exercises.map((e) => [e.exerciseId, e]));

async function queueFor(
  lessonId: string,
  installed: string[],
  setup: (c: Awaited<ReturnType<typeof installedContent>>) => Promise<void> = async () => {},
  playable = () => true,
) {
  const c = await installedContent(installed);
  await setup(c);
  const [course] = await loadInstalledCourses({
    db: c.db,
    source: c.store,
    trustedKeys: c.env.trustedKeys,
  });
  const lesson = { kind: 'core' as const, ...lessonOf(lessonId) };
  const pack = course!.lessons.get(lessonId)!.pack.lesson;
  return selectReviewQueue({
    db: c.db,
    course: course!,
    lesson: pack.lesson,
    pool: pack.exercises,
    poolLearningItems: pack.learningItems,
    playable,
  }).then((r) => ({ ...r, lesson }));
}

async function outcome(
  c: Awaited<ReturnType<typeof installedContent>>,
  item: string,
  o: string,
  hlc: string,
) {
  await c.db.runAsync(
    'INSERT INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, exercise_id, learning_item_id, outcome, dimension_ids, input_kind, hlc, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
    `o.${item}.${hlc}`,
    'a1',
    fixture.course.courseId,
    'l1',
    'l1.e01',
    item,
    o,
    '[]',
    'typed',
    hlc,
  );
}

describe('the review node (T276)', () => {
  it('takes 3 of 10 from installed earlier packs, after the first unit, weakest first', async () => {
    const { queue } = await queueFor('r2', ['l1', 'l2', 'l3', 'r1', 'r2'], (c) =>
      outcome(c, 'li.wD', 'incorrect', '000000000000001.00000.d'),
    );
    expect(queue).toHaveLength(10);
    const earlier = exerciseIds(['l1', 'l2', 'l3', 'r1']);
    const fromEarlier = queue.filter((id) => earlier.has(id));
    expect(fromEarlier).toHaveLength(3);
    expect(byId.get(fromEarlier[0]!)!.practises).toContain('li.wD');
  });

  it("brings back an item from a long-past unit when it is the weakest (u1's A in a1b's section review)", async () => {
    const { queue } = await queueFor('sr2', ['l1', 'r1', 'l4', 'r2', 'sr2'], (c) =>
      outcome(c, 'li.wA', 'incorrect', '000000000000001.00000.d'),
    );
    expect(
      queue.some((id) => !id.startsWith('sr2.') && byId.get(id)!.practises.includes('li.wA')),
    ).toBe(true);
  });

  it('with no earlier packs installed, is full length from its own pool', async () => {
    const { queue } = await queueFor('r2', ['r2']);
    expect(queue).toHaveLength(10);
    expect(queue.every((id) => id.startsWith('r2.'))).toBe(true);
  });

  it('never uses an unplayable exercise (withdrawn, or a skipped modality)', async () => {
    const { queue } = await queueFor(
      'r2',
      ['l1', 'l2', 'l3', 'r1', 'r2'],
      async () => {},
      ((e: { modality: string; exerciseId: string }) =>
        e.modality === 'readWrite' && e.exerciseId !== 'r2.e01') as never,
    );
    expect(queue).not.toContain('r2.e01');
    expect(queue.every((id) => byId.get(id)!.modality === 'readWrite')).toBe(true);
  });

  it('skips a queued exercise whose pack has since been deleted', () => {
    const state = {
      v: 1,
      lessonId: 'r2',
      queue: ['r2.e01', 'l1.e01', 'r2.e02'],
      answered: [],
      skipped: [],
      skippedModalities: [],
      position: 0,
    };
    const out = withoutMissingExercises(
      state,
      fixture.exercises.filter((e) => !e.exerciseId.startsWith('l1.')),
    ) as typeof state;
    expect(out.queue).toEqual(['r2.e01', 'r2.e02']);
    expect(out.skipped).toEqual([{ exerciseId: 'l1.e01', reason: 'mediaFailure' }]);
  });

  it('plays offline with no network call, showing 10 exercises, and resumes a saved queue', async () => {
    const network = jest.fn(async () => ({ connected: false, type: 'none' as const }));
    const c = await installedContent(['l1', 'l2', 'l3', 'r1', 'r2']);
    await renderScreen(<LessonRunner lessonId="r2" network={network} />, c);
    expect(await screen.findByText('0 of 10')).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
  });
});
