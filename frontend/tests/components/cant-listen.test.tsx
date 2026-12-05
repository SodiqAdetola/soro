// T109: listening in the lesson runner (FR-027, FR-028, FR-029, FR-032; spec User Story 2
// scenarios 2 and 3), on the fixture listening lesson l3. "Can't listen now" removes the current
// and remaining listening exercises without recording errors, and the lesson still completes; so
// does a lesson started with the listening setting off. An exercise's accessible "skip"
// alternative and a clip that fails to load each skip only that exercise.
import type { Exercise } from '@soro/content-schema';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { setSetting } from '../../src/settings/store.ts';
import { loadAttempt } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { players } from '../helpers/expo-audio.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

beforeEach(() => {
  jest.clearAllMocks();
  players.length = 0;
});

const items = new Map(fixture.items.map((i) => [i.itemId, i]));
const text = (id: string) => items.get(id)?.text ?? '';
const byId = new Map(fixture.exercises.map((e) => [e.exerciseId, e]));
const fullL3 = fixture.lessons.find((l) => l.lessonId === 'l3')!;
// The dev course has no speech source, so l3's speaking exercise (l3.e11, T116) is skipped from
// the start: these tests follow the exercises l3 actually presents.
const SPEAKING = fullL3.exerciseIds.filter((id) => byId.get(id)!.modality === 'speaking');
const l3 = { ...fullL3, exerciseIds: fullL3.exerciseIds.filter((id) => !SPEAKING.includes(id)) };
const LISTENING = l3.exerciseIds.filter((id) => byId.get(id)!.modality === 'listening');
const READ_WRITE = l3.exerciseIds.filter((id) => byId.get(id)!.modality === 'readWrite');
const INSTRUCTION: Record<string, string> = {
  chooseWhatYouHear: 'Choose what you hear',
  typeWhatYouHear: 'Type what you hear',
  buildWhatYouHear: 'Build what you hear from the words below',
  chooseTranslation: 'Choose the correct translation',
  matchPicture: 'Choose the matching picture',
  typeTranslation: 'Type the translation',
  selectMissingWord: 'Choose the missing word',
  wordBankBuild: 'Build the sentence from the words below',
};

/** The completion screen opened, counting only the exercises answered (not skipped ones). */
const completed = (answered: number) =>
  expect(mockRouter.replace).toHaveBeenCalledWith({
    pathname: '/lesson/complete',
    params: { lessonId: 'l3', answered: String(answered) },
  });

/** Waits for `id` to be the exercise on screen. */
const showing = async (id: string) =>
  screen.findByRole('header', { name: INSTRUCTION[byId.get(id)!.type]! });

/** Answers the reading/writing exercise on screen correctly and continues. */
async function answerCorrectly(e: Exercise) {
  const accepted = e.accepted[0]!.text;
  switch (e.type) {
    case 'wordBankBuild':
      for (const w of accepted.split(' '))
        await fireEvent.press(screen.getByRole('button', { name: `Add ${w}` }));
      break;
    case 'typeTranslation':
      await fireEvent.changeText(screen.getByLabelText('Your answer'), accepted);
      break;
    case 'chooseTranslation':
    case 'selectMissingWord':
      await fireEvent.press(
        screen.getByTestId(`option-${e.optionItemIds.find((o) => text(o) === accepted)}`),
      );
      break;
    case 'matchPicture':
      await fireEvent.press(screen.getByRole('radio', { name: accepted }));
      break;
    default:
      throw new Error(`no driver for ${e.type}`);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
}

const outcomeExerciseIds = async (db: Awaited<ReturnType<typeof installedContent>>['db']) =>
  (
    await db.getAllAsync<{ exercise_id: string }>('SELECT DISTINCT exercise_id FROM item_outcomes')
  ).map((r) => r.exercise_id);

describe("Can't listen now (FR-027; scenario 2)", () => {
  it('is offered on listening exercises, with the audio controls', async () => {
    await renderScreen(<LessonRunner lessonId="l3" />, await installedContent(['l1', 'l2', 'l3']));
    await showing(l3.exerciseIds[0]!);
    expect(screen.getByRole('button', { name: 'Can’t listen now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play slowly' })).toBeTruthy();
    expectAccessible(screen as never);
  });

  it('removes the current and remaining listening exercises; the lesson still completes', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(l3.exerciseIds[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));

    // Only the reading/writing exercises remain, in lesson order, with no "Can't listen now".
    for (const id of READ_WRITE) {
      await showing(id);
      expect(screen.queryByRole('button', { name: 'Can’t listen now' })).toBeNull();
      expect(screen.queryByTestId('listen-card')).toBeNull();
      await answerCorrectly(byId.get(id)!);
    }
    completed(READ_WRITE.length);

    // Nothing was recorded for the skipped listening exercises: no outcome, no answer.
    const outcomes = await outcomeExerciseIds(c.db);
    expect(outcomes.sort()).toEqual([...READ_WRITE].sort());
  });

  it('saves the skip at once, so a resumed attempt keeps it', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    const first = await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(l3.exerciseIds[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));
    await showing(READ_WRITE[0]!);
    const saved = (await loadAttempt(c.db, 'l3'))!.session as {
      skippedModalities: string[];
      queue: string[];
      skipped: { exerciseId: string; reason: string }[];
    };
    // The dev course has no speech source, so speaking is skipped from the start (T116).
    expect(saved.skippedModalities).toEqual(['speaking', 'listening']);
    expect(saved.queue).toEqual(READ_WRITE);
    expect(saved.skipped.map((s) => s.exerciseId).sort()).toEqual(
      [...SPEAKING, ...LISTENING].sort(),
    );
    expect(new Set(saved.skipped.map((s) => s.reason))).toEqual(new Set(['modality']));
    await first.unmount();

    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(READ_WRITE[0]!);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `0 of ${READ_WRITE.length}`,
    });
  });

  it('completes at once when only listening exercises remain', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    const last = l3.exerciseIds.at(-1)!;
    expect(byId.get(last)!.modality).toBe('listening');
    // A saved attempt in which only the last exercise, a listening one, remains.
    const state = {
      v: 1,
      lessonId: 'l3',
      queue: [last],
      answered: l3.exerciseIds.slice(0, -1),
      skipped: [],
      skippedModalities: [],
      position: l3.exerciseIds.length - 1,
      seenItems: [],
    };
    await c.db.runAsync(
      'INSERT INTO attempts (lesson_id, state) VALUES (?, ?)',
      'l3',
      JSON.stringify({ session: state, answers: [] }),
    );
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(last);
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));
    await waitFor(() => completed(l3.exerciseIds.length - 1));
  });
});

describe('listening turned off in settings (FR-028; scenario 3)', () => {
  it('presents no listening exercise, and the lesson completes and unlocks as usual', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await setSetting(c.db, 'listening', false);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(READ_WRITE[0]!);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `0 of ${READ_WRITE.length}`,
    });
    // Nothing plays by itself with listening off (FR-083); tiles and options still play when
    // tapped, so clips appear only once the learner answers.
    expect(players).toHaveLength(0);
    for (const id of READ_WRITE) {
      await showing(id);
      expect(screen.queryByTestId('listen-card')).toBeNull();
      await answerCorrectly(byId.get(id)!);
    }
    completed(READ_WRITE.length);
  });
});

describe('a course with no text-to-speech provider (T234; FR-010, FR-028)', () => {
  it('starts every lesson with listening skipped, even with the listening setting on', async () => {
    const c = await installedContent(['l1', 'l2', 'l3'], fixture, { audio: false });
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(READ_WRITE[0]!);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `0 of ${READ_WRITE.length}`,
    });
    expect(players).toHaveLength(0);
    for (const id of READ_WRITE) {
      await showing(id);
      expect(screen.queryByTestId('listen-card')).toBeNull();
      await answerCorrectly(byId.get(id)!);
    }
    completed(READ_WRITE.length);
  });
});

describe('audio after "Can\'t listen now" (T241; FR-083)', () => {
  it('nothing autoplays, but target-language options still play when tapped', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(l3.exerciseIds[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));
    const before = players.length;
    // The first remaining exercise with target-language options.
    const yoText = (o: string) =>
      items.get(o)?.kind === 'text' && items.get(o)?.languageCode === 'yo';
    const id = READ_WRITE.find((x) => byId.get(x)!.optionItemIds.some(yoText))!;
    for (const x of READ_WRITE.slice(0, READ_WRITE.indexOf(id))) {
      await showing(x);
      await answerCorrectly(byId.get(x)!);
    }
    await showing(id);
    const created = players.length;
    const option = byId.get(id)!.optionItemIds.find(yoText)!;
    const tapped = screen.queryByTestId(`option-${option}`);
    if (tapped) await fireEvent.press(tapped);
    else await fireEvent.press(screen.getByRole('button', { name: `Add ${text(option)}` }));
    await waitFor(() => expect(players.length).toBe(created + 1));
    expect(players.at(-1)!.play).toHaveBeenCalled();
    expect(before).toBeLessThanOrEqual(created);
  });
});

describe('"I can\'t use audio" (FR-032; decided 2026-11-29)', () => {
  it('off (the default): no text version, a skip without penalty instead', async () => {
    await renderScreen(<LessonRunner lessonId="l3" />, await installedContent(['l1', 'l2', 'l3']));
    await showing(l3.exerciseIds[0]!);
    expect(screen.queryByRole('button', { name: 'Show as text' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip this exercise' })).toBeTruthy();
  });

  it('on: no tile or option plays, and none shows a speaker icon (T241)', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await setSetting(c.db, 'cantUseAudio', true);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(l3.exerciseIds[0]!);
    const option = byId.get(l3.exerciseIds[0]!)!.optionItemIds[0]!;
    expect(
      screen.queryByTestId(`option-${option}-audio`, { includeHiddenElements: true }),
    ).toBeNull();
    const before = players.length;
    await fireEvent.press(screen.getByTestId(`option-${option}`));
    expect(players.length).toBe(before);
  });

  it('on: listening exercises offer their text version', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await setSetting(c.db, 'cantUseAudio', true);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await showing(l3.exerciseIds[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Show as text' }));
    const alt = byId.get(l3.exerciseIds[0]!)!.accessibleAlternative!;
    expect(
      within(screen.getByTestId('alternative-text')).getByText(text(alt.itemId!)),
    ).toBeTruthy();
  });
});

describe('one listening exercise skipped without penalty', () => {
  /** Goes through l3 in order until `target` shows: reading/writing exercises are answered
   * correctly, and each listening exercise before it is skipped by failing its clip. */
  async function reach(target: string) {
    for (const id of l3.exerciseIds) {
      if (id === target) return showing(id);
      const e = byId.get(id)!;
      await showing(id);
      if (e.modality === 'readWrite') await answerCorrectly(e);
      else await act(async () => players.at(-1)!.emit({ error: 'test: skip' }));
    }
  }

  it('the accessible "skip" alternative skips only that exercise (FR-032; scenario 4)', async () => {
    const target = l3.exerciseIds.find(
      (id) => byId.get(id)!.accessibleAlternative?.kind === 'skip',
    )!;
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await reach(target);
    await fireEvent.press(screen.getByRole('button', { name: 'Skip this exercise' }));
    const next = l3.exerciseIds[l3.exerciseIds.indexOf(target) + 1]!;
    await showing(next);
    const saved = (await loadAttempt(c.db, 'l3'))!.session as {
      queue: string[];
      skipped: { exerciseId: string; reason: string }[];
      skippedModalities: string[];
    };
    expect(saved.skipped).toContainEqual({ exerciseId: target, reason: 'alternative' });
    // Only speaking, which the dev course has no source for (T116): listening is not skipped.
    expect(saved.skippedModalities).toEqual(['speaking']);
    // The later listening exercises are still queued.
    const later = LISTENING.filter(
      (id) => l3.exerciseIds.indexOf(id) > l3.exerciseIds.indexOf(target),
    );
    expect(later.length).toBeGreaterThan(0);
    for (const id of later) expect(saved.queue).toContain(id);
  });

  it('a clip that fails to load skips the exercise as a media failure', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    const first = l3.exerciseIds[0]!;
    await showing(first);
    expect(players.at(-1)!.uri).toMatch(/media\/clipA\.m4a$/);
    await act(async () => players.at(-1)!.emit({ error: 'file not found' }));
    await showing(l3.exerciseIds[1]!);
    const saved = (await loadAttempt(c.db, 'l3'))!.session as {
      skipped: { exerciseId: string; reason: string }[];
    };
    expect(saved.skipped).toEqual([
      ...SPEAKING.map((exerciseId) => ({ exerciseId, reason: 'modality' })),
      { exerciseId: first, reason: 'mediaFailure' },
    ]);
  });
});
