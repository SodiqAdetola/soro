// T064: the local progress repository (data-model.md device tables `completions`, `unlocks`,
// `attempts`; FR-005, FR-036). Completions and unlocks are grow-only; a completed lesson can be
// replayed.
import type { CourseOutline } from '@soro/content-schema';
import { migrate } from '../../src/db/index.ts';
import {
  clearAttempt,
  isUnlocked,
  loadAttempt,
  nextLessonId,
  orderedLessonIds,
  readProgress,
  recordCompletion,
  saveAttempt,
} from '../../src/sync/local-progress.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';

const unit = (unitId: string, order: number, lessons: string[]) => ({
  unitId,
  order,
  stage: 'mixed' as const,
  canDo: { itemId: `en.cando.${unitId}`, version: 1, text: `test can-do ${unitId}` },
  tipIds: [],
  lessons,
});

// Listed out of order on purpose: course order is section order, then unit order (FR-005).
const outline: CourseOutline = {
  courseVersion: '1.0.0',
  sections: [
    { sectionId: 's2', order: 2, cefrLevel: 'A2', units: [unit('u3', 1, ['l4'])] },
    {
      sectionId: 's1',
      order: 1,
      cefrLevel: 'A1',
      units: [unit('u2', 2, ['l3']), unit('u1', 1, ['l1', 'l2'])],
    },
  ],
};

async function freshDb() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

describe('course order (FR-005)', () => {
  it('orders lessons by section, then unit order, then lesson order within the unit', () => {
    expect(orderedLessonIds(outline)).toEqual(['l1', 'l2', 'l3', 'l4']);
  });

  it('the next lesson crosses unit and section boundaries, and the last has none', () => {
    expect(nextLessonId(outline, 'l1')).toBe('l2');
    expect(nextLessonId(outline, 'l2')).toBe('l3');
    expect(nextLessonId(outline, 'l3')).toBe('l4');
    expect(nextLessonId(outline, 'l4')).toBeUndefined();
    expect(nextLessonId(outline, 'nope')).toBeUndefined();
  });

  it('puts each section review node after its last unit and leaves out jump-ahead tests (T271)', () => {
    const withPools: CourseOutline = {
      courseVersion: '1.0.0',
      sections: [
        {
          sectionId: 's2',
          order: 2,
          cefrLevel: 'A2',
          jumpAheadLessonId: 'j2',
          reviewLessonId: 'sr2',
          units: [unit('u3', 1, ['l4', 'r3'])],
        },
        {
          sectionId: 's1',
          order: 1,
          cefrLevel: 'A1',
          reviewLessonId: 'sr1',
          units: [unit('u2', 2, ['l3', 'r2']), unit('u1', 1, ['l1', 'l2', 'r1'])],
        },
      ],
    };
    expect(orderedLessonIds(withPools)).toEqual([
      'l1',
      'l2',
      'r1',
      'l3',
      'r2',
      'sr1',
      'l4',
      'r3',
      'sr2',
    ]);
    // The section review node unlocks after the last unit's review node, and unlocks the next
    // section; the jump-ahead test is never in the sequence.
    expect(nextLessonId(withPools, 'r2')).toBe('sr1');
    expect(nextLessonId(withPools, 'sr1')).toBe('l4');
    expect(nextLessonId(withPools, 'j2')).toBeUndefined();
  });

  it('only the first lesson is unlocked for a new learner', async () => {
    const progress = await readProgress(await freshDb());
    expect(orderedLessonIds(outline).map((id) => isUnlocked(outline, progress, id))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});

describe('recordCompletion', () => {
  it('records the completion and unlocks the next lesson', async () => {
    const db = await freshDb();
    await recordCompletion(db, outline, 'l1');
    const p = await readProgress(db);
    expect([...p.completed]).toEqual(['l1']);
    expect([...p.unlocked]).toEqual(['l2']);
    expect(isUnlocked(outline, p, 'l2')).toBe(true);
    expect(isUnlocked(outline, p, 'l3')).toBe(false);
  });

  it('is grow-only: replaying a completed lesson keeps everything', async () => {
    const db = await freshDb();
    await recordCompletion(db, outline, 'l1');
    await recordCompletion(db, outline, 'l2');
    await recordCompletion(db, outline, 'l1'); // replay (FR-005)
    const p = await readProgress(db);
    expect([...p.completed].sort()).toEqual(['l1', 'l2']);
    expect([...p.unlocked].sort()).toEqual(['l2', 'l3']);
  });

  it('clears the in-progress attempt, in the same transaction', async () => {
    const db = await freshDb();
    await saveAttempt(db, 'l1', { session: { v: 1 }, answers: [] });
    await recordCompletion(db, outline, 'l1');
    expect(await loadAttempt(db, 'l1')).toBeNull();
  });

  it('completing the last lesson unlocks nothing new', async () => {
    const db = await freshDb();
    await recordCompletion(db, outline, 'l4');
    expect([...(await readProgress(db)).unlocked]).toEqual([]);
  });
});

describe('attempts (FR-036)', () => {
  it('saves, overwrites and loads the attempt state as JSON', async () => {
    const db = await freshDb();
    expect(await loadAttempt(db, 'l1')).toBeNull();
    await saveAttempt(db, 'l1', { session: { v: 1, position: 1 }, answers: [] });
    await saveAttempt(db, 'l1', { session: { v: 1, position: 2 }, answers: [{ exerciseId: 'e' }] });
    expect(await loadAttempt(db, 'l1')).toEqual({
      session: { v: 1, position: 2 },
      answers: [{ exerciseId: 'e' }],
    });
    const rows = await db.getAllAsync('SELECT lesson_id FROM attempts');
    expect(rows).toHaveLength(1);
  });

  it('clearAttempt removes only that lesson', async () => {
    const db = await freshDb();
    await saveAttempt(db, 'l1', { session: {}, answers: [] });
    await saveAttempt(db, 'l2', { session: {}, answers: [] });
    await clearAttempt(db, 'l1');
    expect(await loadAttempt(db, 'l1')).toBeNull();
    expect(await loadAttempt(db, 'l2')).not.toBeNull();
  });

  it('treats a corrupt row as no attempt', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO attempts (lesson_id, state) VALUES ('l1', '[1]')");
    expect(await loadAttempt(db, 'l1')).toBeNull();
  });
});
