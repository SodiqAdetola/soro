// A test build of one unit, played as the phone plays it (spec 002 FR-046). `start:unit <unit>
// --build-only` first writes the seed the app bundles (dev-seed.generated.ts); this then starts from
// an empty phone with the app's own start-up: installs the seed, opens the course, and answers a
// whole lesson through the real components. Run by the unit journey's CI job and by hand:
//
//   SORO_TEST_BUILD=1 pnpm --filter @soro/frontend exec jest tests/packs/test-build.test.tsx
//
// Without SORO_TEST_BUILD it is skipped, because the seed is not in the repository.
import type { Exercise } from '@soro/content-schema';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { LessonComplete } from '../../app/lesson/complete.tsx';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { migrate } from '../../src/db/index.ts';
import type { ContentEnv } from '../../src/packs/context.tsx';
import type { DevSeed } from '../../src/packs/dev-seed.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { prepareContent } from '../../src/packs/prepare.ts';
import { appTrustedKeys } from '../../src/packs/trusted-keys.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { memoryStore } from '../helpers/packs.ts';
import { renderScreen } from '../helpers/screen.tsx';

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

const run = process.env.SORO_TEST_BUILD ? describe : describe.skip;

run('a test build of one unit', () => {
  it('installs on an empty phone, shows only its unit, and plays a lesson to the end', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const seed = (require('../../src/packs/dev-seed.generated.ts') as { DEV_SEED: DevSeed })
      .DEV_SEED;
    expect(seed.only).toBe(true);
    const db = memoryDb();
    await migrate(db);
    const store = memoryStore();
    const trustedKeys = appTrustedKeys();
    await prepareContent(db, store);
    const courses = await loadInstalledCourses({ db, source: store, trustedKeys });
    expect(courses).toHaveLength(1);
    const course = courses[0]!;
    // Every lesson the course lists is on the phone: nothing asks to be downloaded.
    const units = course.outline.sections.flatMap((s) => s.units);
    const listed = course.outline.sections.flatMap((s) => [
      ...s.units.flatMap((u) => u.lessons),
      ...[s.reviewLessonId, s.jumpAheadLessonId].filter((l): l is string => !!l),
    ]);
    expect([...course.lessons.keys()].sort()).toEqual([...listed].sort());

    const env: ContentEnv = { store, trustedKeys, prepare: async () => {} };
    const [first, second] = units[0]!.lessons as [string, string];
    await renderScreen(<CourseScreen />, { db, env });
    expect(await screen.findByRole('header', { name: 'Unit 1' })).toBeTruthy();
    expect(screen.getByTestId(`lesson-${first}`).props.accessibilityLabel).toBe(
      'Lesson 1, Unlocked',
    );
    expect(screen.queryByText('Not downloaded')).toBeNull();
    await cleanup();

    const { lesson, exercises, items } = course.lessons.get(first)!.pack.lesson;
    const byId = new Map(exercises.map((e) => [e.exerciseId, e]));
    const text = new Map(items.map((i) => [i.itemId, i.text ?? '']));
    await renderScreen(<LessonRunner lessonId={first} />, { db, env });
    const played: string[] = [];
    for (const id of lesson.exerciseIds) {
      const e = byId.get(id)!;
      // Expo Go has no speech recogniser: speaking comes as its typed replacement (FR-096).
      const shown = e.replacementExerciseId ? byId.get(e.replacementExerciseId)! : e;
      await screen.findByTestId('exercise-check');
      await answer(shown, text);
      expect(await screen.findByText('Correct')).toBeTruthy();
      played.push(shown.type);
      await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    }
    expect(played.length).toBeGreaterThanOrEqual(10);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(mockRouter.replace.mock.calls[0]![0].pathname).toBe('/lesson/complete');
    await cleanup();
    await renderScreen(<LessonComplete lessonId={first} answered={played.length} />, { db, env });
    expect(await screen.findByTestId('celebration', { includeHiddenElements: true })).toBeTruthy();
    await waitFor(async () =>
      expect(await db.getAllAsync('SELECT * FROM completions')).toHaveLength(1),
    );
    await cleanup();

    await renderScreen(<CourseScreen />, { db, env });
    expect((await screen.findByTestId(`lesson-${second}`)).props.accessibilityLabel).toBe(
      'Lesson 2, Unlocked',
    );
  }, 60_000);
});

/** The right answer, given as a learner gives it. */
async function answer(e: Exercise, text: ReadonlyMap<string, string>) {
  const right = e.accepted[0]!;
  switch (e.type) {
    case 'chooseTranslation':
      await fireEvent.press(screen.getByTestId(`option-${right.itemId}`));
      break;
    case 'typeTranslation':
    case 'typeWhatYouHear':
      await fireEvent.changeText(screen.getByLabelText('Your answer'), right.text);
      break;
    case 'matchPairs':
      for (const a of e.accepted) {
        await fireEvent.press(screen.getByTestId(`pair-option-${a.itemId}`));
      }
      break;
    case 'wordBankBuild': {
      // The tiles that spell the answer, in its order.
      let rest = right.text;
      while (rest) {
        const tile = e.optionItemIds.find((id) => text.get(id) && rest.startsWith(text.get(id)!));
        if (!tile) throw new Error(`no tile starts ${rest}`);
        await fireEvent.press(screen.getByRole('button', { name: `Add ${text.get(tile)!}` }));
        rest = rest.slice(text.get(tile)!.length).replace(/^[\s\p{P}]+/u, '');
      }
      break;
    }
    default:
      throw new Error(`no driver for ${e.type}`);
  }
  await fireEvent.press(screen.getByTestId('exercise-check'));
}
