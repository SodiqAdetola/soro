// T203: the device per-item history (data-model.md `item_outcomes`, `tips_seen`; FR-071 to
// FR-073): atomic with the attempt, append-only, no text columns, and the seen-items query.
import { migrate } from '../../src/db/index.ts';
import {
  markTipSeen,
  saveAnswer,
  seenLearningItemIds,
  seenTipIds,
  type AttemptOutcomes,
} from '../../src/sync/item-outcomes.ts';
import { loadAttempt } from '../../src/sync/local-progress.ts';
import { UUIDV7 } from '../../src/lib/uuidv7.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';

async function freshDb() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

const outcomes = (over: Partial<AttemptOutcomes> = {}): AttemptOutcomes => ({
  attemptId: 'a1',
  courseId: 'c1',
  lessonId: 'l1',
  exerciseId: 'e1',
  inputKind: 'typed',
  items: [
    { learningItemId: 'li.a', outcome: 'acceptedWithDifferences', dimensionIds: ['tone'] },
    { learningItemId: 'li.b', outcome: 'correct', dimensionIds: [] },
  ],
  ...over,
});
const record = { session: { v: 1 }, answers: [{ exerciseId: 'e1' }] };

describe('saveAnswer', () => {
  it('writes the attempt and one row per item, with UUIDv7 outcome IDs', async () => {
    const db = await freshDb();
    await saveAnswer(db, 'l1', record, outcomes());
    expect(await loadAttempt(db, 'l1')).toEqual(record);
    const rows = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM item_outcomes ORDER BY learning_item_id',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      attempt_id: 'a1',
      course_id: 'c1',
      lesson_id: 'l1',
      exercise_id: 'e1',
      learning_item_id: 'li.a',
      outcome: 'acceptedWithDifferences',
      dimension_ids: '["tone"]',
      input_kind: 'typed',
      hlc: expect.stringMatching(/^\d{15}\.\d{5}\.[A-Za-z0-9_-]+$/), // set on write (T080)
      synced: 0,
    });
    expect(String(rows[0]!.outcome_id)).toMatch(UUIDV7);
  });

  it('is atomic: if an outcome row fails, the attempt is not written either', async () => {
    const db = await freshDb();
    const bad = outcomes({
      items: [{ learningItemId: 'li.a', outcome: 'nope' as 'correct', dimensionIds: [] }],
    });
    await expect(saveAnswer(db, 'l1', record, bad)).rejects.toThrow();
    expect(await loadAttempt(db, 'l1')).toBeNull();
    expect(await db.getAllAsync('SELECT * FROM item_outcomes')).toEqual([]);
  });

  it('writes only the attempt when the exercise practises nothing', async () => {
    const db = await freshDb();
    await saveAnswer(db, 'l1', record, undefined);
    expect(await loadAttempt(db, 'l1')).toEqual(record);
    expect(await db.getAllAsync('SELECT * FROM item_outcomes')).toEqual([]);
  });

  it('is append-only: rows cannot be changed or deleted, except hlc and synced', async () => {
    const db = await freshDb();
    await saveAnswer(db, 'l1', record, outcomes());
    await expect(db.runAsync("UPDATE item_outcomes SET outcome = 'correct'")).rejects.toThrow(
      /append-only/,
    );
    await expect(db.runAsync('DELETE FROM item_outcomes')).rejects.toThrow(/append-only/);
    await db.runAsync("UPDATE item_outcomes SET hlc = 'x', synced = 1");
    expect(await db.getAllAsync('SELECT synced FROM item_outcomes')).toEqual([
      { synced: 1 },
      { synced: 1 },
    ]);
  });

  it('appends a new row for every attempt, even for the same item', async () => {
    const db = await freshDb();
    await saveAnswer(db, 'l1', record, outcomes());
    await saveAnswer(db, 'l1', record, outcomes({ attemptId: 'a2' }));
    expect((await db.getAllAsync('SELECT * FROM item_outcomes')).length).toBe(4);
  });

  it('has no column that could hold answer text or audio', async () => {
    const db = await freshDb();
    const cols = (await db.getAllAsync<{ name: string }>('PRAGMA table_info(item_outcomes)')).map(
      (c) => c.name,
    );
    for (const c of cols) expect(c).not.toMatch(/text|value|answer|input_value|audio|recording/i);
  });
});

describe('seenLearningItemIds', () => {
  it('lists items with any non-skipped outcome in the course', async () => {
    const db = await freshDb();
    await saveAnswer(db, 'l1', record, outcomes());
    await saveAnswer(
      db,
      'l1',
      record,
      outcomes({
        attemptId: 'a2',
        items: [{ learningItemId: 'li.skipped', outcome: 'skipped', dimensionIds: [] }],
      }),
    );
    await saveAnswer(db, 'l9', record, outcomes({ attemptId: 'a3', courseId: 'other' }));
    expect([...(await seenLearningItemIds(db, 'c1'))].sort()).toEqual(['li.a', 'li.b']);
    expect([...(await seenLearningItemIds(db, 'c2'))]).toEqual([]);
  });

  it('counts an incorrect answer as seen', async () => {
    const db = await freshDb();
    await saveAnswer(
      db,
      'l1',
      record,
      outcomes({ items: [{ learningItemId: 'li.x', outcome: 'incorrect', dimensionIds: [] }] }),
    );
    expect([...(await seenLearningItemIds(db, 'c1'))]).toEqual(['li.x']);
  });
});

describe('tips_seen', () => {
  it('records a Tip once and lists it', async () => {
    const db = await freshDb();
    await markTipSeen(db, 'tip1');
    await markTipSeen(db, 'tip1');
    expect([...(await seenTipIds(db))]).toEqual(['tip1']);
  });
});
