// T061: the lesson runner. It drives the engine session, writes the attempt to SQLite after every
// answer (FR-036) in the data-model.md "Answer attempt" shape, re-queues incorrect answers
// (FR-021), skips media failures without penalty, resumes from the saved state, and opens the
// completion screen when the queue is empty.
import type { Exercise } from '@soro/content-schema';
import { createLessonSession } from '@soro/engine';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { UUIDV7 } from '../../src/lib/uuidv7.ts';
import { loadAttempt } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen, resumeAt } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

beforeEach(() => jest.clearAllMocks());

const items = new Map(fixture.items.map((i) => [i.itemId, i]));
const text = (id: string) => items.get(id)?.text ?? '';
const byId = new Map(fixture.exercises.map((e) => [e.exerciseId, e]));
const l1 = fixture.lessons.find((l) => l.lessonId === 'l1')!;
// l1 opens with its introductions (T199); the word bank l1.e01 comes after them.
const WORD_BANK = l1.exerciseIds.indexOf('l1.e01');

/** Answers the exercise on screen correctly, through its real component, then presses Check. */
async function answerCorrectly(e: Exercise) {
  const accepted = e.accepted[0]!.text;
  switch (e.type) {
    case 'wordBankBuild':
      for (const w of accepted.split(' '))
        await fireEvent.press(screen.getByRole('button', { name: `Add ${w}` }));
      break;
    case 'typeTranslation':
    case 'typeMissingWord':
      await fireEvent.changeText(screen.getByLabelText('Your answer'), accepted);
      break;
    case 'selectMissingWord':
    case 'chooseTranslation':
      await fireEvent.press(
        screen.getByTestId(`option-${e.optionItemIds!.find((o) => text(o) === accepted)}`),
      );
      break;
    case 'matchPicture':
      await fireEvent.press(screen.getByRole('radio', { name: accepted }));
      break;
    case 'matchPairs':
      for (const a of e.accepted) {
        await fireEvent.press(
          screen.getByTestId(`pair-option-${e.optionItemIds!.find((o) => text(o) === a.text)}`),
        );
      }
      break;
    default:
      throw new Error(`no driver for ${e.type}`);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
}

/** Gives a wrong answer through the exercise's real component, then presses Check. */
async function answerWrongly(e: Exercise) {
  switch (e.type) {
    case 'typeTranslation':
    case 'typeMissingWord':
      await fireEvent.changeText(screen.getByLabelText('Your answer'), 'zzz');
      break;
    case 'selectMissingWord':
    case 'chooseTranslation':
      await fireEvent.press(
        screen.getByTestId(
          `option-${e.optionItemIds!.find((o) => !e.accepted.some((a) => a.text === text(o)))}`,
        ),
      );
      break;
    default:
      throw new Error(`no wrong-answer driver for ${e.type}`);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
}

const continueOn = async () =>
  fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));

describe('LessonRunner', () => {
  it('is modal: a close button and no Back; closing returns to the course beneath (T229)', async () => {
    await renderScreen(<LessonRunner lessonId="l1" />, await installedContent());
    const close = await screen.findByRole('button', { name: 'Close lesson' });
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await fireEvent.press(close);
    // Back to the tabs already under the modal, never a second copy of them.
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/course');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('starts at the first exercise with progress 0 of 12', async () => {
    const c = await installedContent();
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    expect(l1.exerciseIds[0]).toBe('l1.e10');
    expect(await screen.findByRole('header', { name: 'Choose the matching picture' })).toBeTruthy();
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ text: '0 of 12' });
  });

  it('saves the answer before feedback shows, in the Answer attempt shape', async () => {
    const c = await installedContent();
    await resumeAt(c.db, 'l1', 'l1.e01');
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    await answerCorrectly(byId.get('l1.e01')!);
    expect(await screen.findByText('Correct')).toBeTruthy();
    const saved = await loadAttempt(c.db, 'l1');
    expect(saved?.answers).toEqual([
      {
        attemptId: expect.stringMatching(UUIDV7),
        exerciseId: 'l1.e01',
        input: { kind: 'tiles', value: byId.get('l1.e01')!.accepted[0]!.text },
        outcome: 'correct',
        differences: [],
        items: [
          { learningItemId: 'li.wA', outcome: 'correct', dimensionIds: [] },
          { learningItemId: 'li.wB', outcome: 'correct', dimensionIds: [] },
        ],
      },
    ]);
    expect(saved?.session).toMatchObject({
      lessonId: 'l1',
      position: WORD_BANK + 1,
      answered: l1.exerciseIds.slice(0, WORD_BANK + 1),
    });
    await continueOn();
    expect(
      await screen.findByRole('header', { name: 'Build the sentence from the words below' }),
    ).toBeTruthy();
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `${WORD_BANK + 1} of 12`,
    });
  });

  it('saves differences per dimension and word, and never a recording', async () => {
    const c = await installedContent();
    await resumeAt(c.db, 'l1', 'l1.e01');
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    // Skip ahead: answer e01 and e02, then type e03 without marks.
    await answerCorrectly(byId.get('l1.e01')!);
    await continueOn();
    await answerCorrectly(byId.get('l1.e02')!);
    await continueOn();
    await fireEvent.changeText(await screen.findByLabelText('Your answer'), 'zoke');
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Correct, but check the marks')).toBeTruthy();
    const last = (await loadAttempt(c.db, 'l1'))!.answers.at(-1) as {
      differences: unknown[];
      outcome: string;
    };
    expect(last.outcome).toBe('acceptedWithDifferences');
    expect(last.differences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dimensionId: 'tone', wordIndex: 0, positions: [1, 3] }),
        expect.objectContaining({ dimensionId: 'underdot', wordIndex: 0, positions: [1, 3] }),
      ]),
    );
    expect(JSON.stringify(last)).not.toMatch(/audio|recording/i);
  });

  it('re-queues an incorrect answer at the end (FR-021)', async () => {
    const c = await installedContent();
    await resumeAt(c.db, 'l1', 'l1.e01');
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    const e01 = byId.get('l1.e01')!;
    const [first, second] = e01.accepted[0]!.text.split(' ');
    await fireEvent.press(await screen.findByRole('button', { name: `Add ${second}` }));
    await fireEvent.press(screen.getByRole('button', { name: `Add ${first}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    const session = (await loadAttempt(c.db, 'l1'))!.session as { queue: string[] };
    expect(session.queue.at(-1)).toBe('l1.e01');
    expect(session.queue[0]).toBe('l1.e02');
  });

  it('runs the whole lesson, with a repeat, then opens the completion screen', async () => {
    const c = await installedContent();
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    // Get the first exercise (a picture) wrong once: it must come back at the end.
    const first = l1.exerciseIds[0]!;
    await fireEvent.press(screen.getByRole('radio', { name: text('yo.picB') }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    await continueOn();
    const order = [...l1.exerciseIds.slice(1), first];
    for (const id of order) {
      await screen.findByRole('button', { name: 'Check' });
      await answerCorrectly(byId.get(id)!);
      await screen.findByTestId('feedback');
      expect(screen.queryByText('Not quite')).toBeNull();
      await continueOn();
    }
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/lesson/complete',
      params: { lessonId: 'l1', answered: '12' },
    });
  }, 30000);

  it('skips an exercise whose picture fails to load, without penalty', async () => {
    const c = await installedContent();
    // The first exercise is the first picture exercise.
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await fireEvent(await screen.findByTestId('picture-yo.picA'), 'error', {
      nativeEvent: { error: 'x' },
    });
    const saved = (await loadAttempt(c.db, 'l1'))!;
    expect(saved.session).toMatchObject({
      skipped: [{ exerciseId: 'l1.e10', reason: 'mediaFailure' }],
    });
    expect(saved.answers).toEqual([
      expect.objectContaining({ exerciseId: 'l1.e10', outcome: 'skipped' }),
    ]);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ text: '0 of 11' });
  });

  it('resumes from the saved state', async () => {
    const c = await installedContent();
    await resumeAt(c.db, 'l1', 'l1.e01');
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    expect(
      await screen.findByRole('header', { name: 'Build the sentence from the words below' }),
    ).toBeTruthy();
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
      text: `${WORD_BANK} of 12`,
    });
  });

  it('a saved state that is already complete goes straight to the completion screen', async () => {
    const c = await installedContent();
    let s = createLessonSession(l1, fixture.exercises);
    for (const id of l1.exerciseIds) s = s.submit(id, 'correct');
    await c.db.runAsync(
      'INSERT INTO attempts (lesson_id, state) VALUES (?, ?)',
      'l1',
      JSON.stringify({ session: s.serialize(), answers: [] }),
    );
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/lesson/complete',
      params: { lessonId: 'l1', answered: '12' },
    });
  });

  it('a lesson that is not downloaded says so, worded for offline, and leads to Downloads (T082)', async () => {
    const c = await installedContent(['l1']);
    const offline = async () => ({ connected: false, type: 'none' as const });
    await renderScreen(<LessonRunner lessonId="l2" network={offline} />, c);
    expect(await screen.findByText('This lesson isn’t downloaded yet')).toBeTruthy();
    expect(screen.getByText(/You’re offline/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Downloads' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/downloads');
  });

  it('online, a lesson that is not downloaded asks for it to be downloaded first', async () => {
    const c = await installedContent(['l1']);
    const online = async () => ({ connected: true, type: 'wifi' as const });
    await renderScreen(<LessonRunner lessonId="l2" network={online} />, c);
    expect(
      await screen.findByText('Download it first. After that it works with no connection.'),
    ).toBeTruthy();
  });

  it('saves the answer before the feedback appears, so a force-quit loses nothing (T082; FR-036)', async () => {
    const c = await installedContent(['l1']);
    const offline = async () => ({ connected: false, type: 'none' as const });
    await renderScreen(<LessonRunner lessonId="l1" network={offline} />, c);
    await screen.findByRole('progressbar');
    await answerCorrectly(byId.get(l1.exerciseIds[0]!)!);
    // The feedback is showing; if the app were killed now, this is what it resumes from (the
    // resume itself is covered by 'resumes from the saved state').
    await screen.findByRole('button', { name: 'Continue' });
    const saved = await loadAttempt(c.db, 'l1');
    expect(saved?.session).toMatchObject({
      lessonId: 'l1',
      position: 1,
      answered: [l1.exerciseIds[0]],
    });
  });

  it('refuses a lesson whose pack fails verification', async () => {
    const d = await installedContent(['l1']);
    const dir = [...d.store.dirs.keys()][0]!;
    d.store.dirs.get(dir)!.set('lesson.json', new TextEncoder().encode('{}'));
    await renderScreen(<LessonRunner lessonId="l1" />, d);
    expect(await screen.findByText("This lesson isn't available")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });

  it('is accessible and renders in RTL', async () => {
    const c = await installedContent();
    const s = await renderScreen(<LessonRunner lessonId="l1" />, { ...c, locale: 'qps-rtl' });
    expect(await screen.findByRole('button', { name: pseudo('Check') })).toBeTruthy();
    expectAccessible(s);
  });

  describe('per-item outcomes and the new-item marker (T204; FR-071, FR-073)', () => {
    type Row = {
      learning_item_id: string;
      outcome: string;
      dimension_ids: string;
      attempt_id: string;
    };
    const rows = (db: Awaited<ReturnType<typeof installedContent>>['db']) =>
      db.getAllAsync<Row & { course_id: string; input_kind: string }>(
        'SELECT * FROM item_outcomes ORDER BY learning_item_id',
      );

    it("marks the introducing exercise's item as new, with its meaning, in words", async () => {
      const c = await installedContent();
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      const marker = await screen.findByTestId('new-li.wA');
      expect(marker.props.accessibilityLabel).toBe(`New: ${text('yo.wA')}, meaning test word A`);
      expect(screen.getByText('New')).toBeTruthy();
      expect(screen.getByText('test word A')).toBeTruthy();
    });

    it('records one item-outcome row per practised item, with the attempt, in one transaction', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', 'l1.e03');
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await fireEvent.changeText(await screen.findByLabelText('Your answer'), 'zoke');
      await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
      await screen.findByTestId('feedback');
      const saved = (await loadAttempt(c.db, 'l1'))!.answers.at(-1) as {
        attemptId: string;
        items: unknown[];
      };
      expect(saved.items).toEqual([
        {
          learningItemId: 'li.wA',
          outcome: 'acceptedWithDifferences',
          dimensionIds: ['tone', 'underdot'],
        },
      ]);
      const r = await rows(c.db);
      expect(r).toEqual([
        expect.objectContaining({
          attempt_id: saved.attemptId,
          course_id: 'yo-from-en-dev',
          learning_item_id: 'li.wA',
          outcome: 'acceptedWithDifferences',
          dimension_ids: '["tone","underdot"]',
          input_kind: 'typed',
        }),
      ]);
      // No answer text reaches the history (FR-073).
      expect(JSON.stringify(r)).not.toContain('zoke');
    });

    it('records skipped for every practised item when an exercise is skipped', async () => {
      const c = await installedContent();
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await fireEvent(await screen.findByTestId('picture-yo.picA'), 'error', {
        nativeEvent: { error: 'x' },
      });
      await screen.findByTestId('new-li.wB');
      expect(await rows(c.db)).toEqual([
        expect.objectContaining({
          learning_item_id: 'li.wA',
          outcome: 'skipped',
          input_kind: 'selected',
        }),
      ]);
    });

    it('shows no marker for items this attempt has already shown', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', 'l1.e01'); // A and B were practised earlier in this attempt
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await screen.findByRole('header', { name: 'Build the sentence from the words below' });
      expect(screen.queryByText('New')).toBeNull();
    });

    it('marks an unseen practised item as new when its introduction never ran (the fallback)', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', 'l1.e01');
      // Forget what the attempt showed, as if the introductions had been skipped.
      const saved = (await loadAttempt(c.db, 'l1'))!;
      const session = { ...(saved.session as Record<string, unknown>), seenItems: [] };
      await c.db.runAsync(
        'UPDATE attempts SET state = ? WHERE lesson_id = ?',
        JSON.stringify({ ...saved, session }),
        'l1',
      );
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      expect(await screen.findByTestId('new-li.wA')).toBeTruthy();
      expect(screen.getByTestId('new-li.wB')).toBeTruthy();
    });

    it('items seen on this device before are not marked by the fallback', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', 'l1.e01');
      const saved = (await loadAttempt(c.db, 'l1'))!;
      const session = { ...(saved.session as Record<string, unknown>), seenItems: [] };
      await c.db.runAsync(
        'UPDATE attempts SET state = ? WHERE lesson_id = ?',
        JSON.stringify({ ...saved, session }),
        'l1',
      );
      for (const li of ['li.wA', 'li.wB']) {
        await c.db.runAsync(
          "INSERT INTO item_outcomes (outcome_id, attempt_id, course_id, lesson_id, exercise_id, learning_item_id, outcome, input_kind) VALUES (?, 'a0', 'yo-from-en-dev', 'l1', 'x', ?, 'correct', 'typed')",
          `o-${li}`,
          li,
        );
      }
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await screen.findByRole('header', { name: 'Build the sentence from the words below' });
      expect(screen.queryByText('New')).toBeNull();
    });

    it('renders the marker accessibly in RTL', async () => {
      const c = await installedContent();
      const s = await renderScreen(<LessonRunner lessonId="l1" />, { ...c, locale: 'qps-rtl' });
      expect(await screen.findByTestId('new-li.wA')).toBeTruthy();
      expect(screen.getByText(pseudo('New'))).toBeTruthy();
      expectAccessible(s);
    });
  });

  describe('the "Missed earlier" marker (T235; FR-021, FR-031)', () => {
    /** Saves an attempt whose current exercise is l1.e01, coming back after an incorrect answer. */
    async function retrying(db: Parameters<typeof resumeAt>[0]) {
      let s = createLessonSession(l1, fixture.exercises);
      for (const id of l1.exerciseIds) s = s.submit(id, id === 'l1.e01' ? 'incorrect' : 'correct');
      expect(s.next()?.exerciseId).toBe('l1.e01');
      await db.runAsync(
        'INSERT INTO attempts (lesson_id, state) VALUES (?, ?)',
        'l1',
        JSON.stringify({ session: s.serialize(), answers: [] }),
      );
    }

    it('is not shown on a first showing', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', 'l1.e01');
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await screen.findByRole('button', { name: 'Check' });
      expect(screen.queryByTestId('missed-earlier')).toBeNull();
    });

    it.each(['light', 'dark'] as const)(
      'marks a retried exercise in words, announced by screen readers (%s theme)',
      async (scheme) => {
        const c = await installedContent();
        await retrying(c.db);
        await renderScreen(<LessonRunner lessonId="l1" />, { ...c, scheme });
        const marker = await screen.findByTestId('missed-earlier');
        expect(marker.props.accessibilityLabel).toBe('Missed earlier');
        expect(screen.getByText('Missed earlier')).toBeTruthy();
      },
    );

    it('appears after an incorrect answer comes back in the same run', async () => {
      const c = await installedContent();
      await resumeAt(c.db, 'l1', l1.exerciseIds.at(-1)!);
      await renderScreen(<LessonRunner lessonId="l1" />, c);
      await screen.findByRole('button', { name: 'Check' });
      const last = byId.get(l1.exerciseIds.at(-1)!)!;
      expect(screen.queryByTestId('missed-earlier')).toBeNull();
      // A wrong answer, then it is the only exercise left, so it comes straight back.
      await answerWrongly(last);
      expect(await screen.findByText('Not quite')).toBeTruthy();
      await continueOn();
      expect(await screen.findByTestId('missed-earlier')).toBeTruthy();
    });

    it('renders accessibly in RTL', async () => {
      const c = await installedContent();
      await retrying(c.db);
      const s = await renderScreen(<LessonRunner lessonId="l1" />, { ...c, locale: 'qps-rtl' });
      expect(await screen.findByText(pseudo('Missed earlier'))).toBeTruthy();
      expectAccessible(s);
    });
  });
});

describe('word hints in the lesson (T240, T241; FR-081)', () => {
  const items = new Map(fixture.items.map((i) => [i.itemId, i]));
  const t = (id: string) => items.get(id)!.text!;

  it('a target-language prompt word shows its meaning, unless that meaning is the answer', async () => {
    const c = await installedContent(['l1', 'l2']);
    // l1.e10: the prompt yo.wA, answered with a picture, so its meaning may be shown.
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('header', { name: 'Choose the matching picture' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Got it' }));
    expect(screen.getByRole('button', { name: `${t('yo.wA')}, ${t('en.wA')}` })).toBeTruthy();
  });

  it('gives no hint when the meaning is the accepted answer (l1.e08)', async () => {
    const c = await installedContent(['l1', 'l2']);
    await resumeAt(c.db, 'l1', 'l1.e08');
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('header', { name: 'Choose the correct translation' });
    await waitFor(() => expect(screen.getAllByText(t('yo.wC')).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: new RegExp(`^${t('yo.wC')},`) })).toBeNull();
  });
});
