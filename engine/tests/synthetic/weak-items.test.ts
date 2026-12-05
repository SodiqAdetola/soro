// T273: weak items and pools over the zz-synthetic fixture course (two sections, review nodes,
// section review nodes, a jump-ahead test; content/fixtures/README.md "Unit shape"). Selection
// never reads a language: it runs on the synthetic language as on any other.
import { describe, expect, it } from 'vitest';
import { exerciseSchema, lessonSchema } from '@soro/content-schema';
import {
  createLessonSession,
  rankWeakItems,
  selectJumpAhead,
  selectReview,
  selectSectionReview,
} from '../../src/index.ts';
import lessonsJson from '../../../content/fixtures/zz-synthetic-dev/lessons.json';
import exercisesJson from '../../../content/fixtures/zz-synthetic-dev/exercises.json';
import itemsJson from '../../../content/fixtures/zz-synthetic-dev/learning-items.json';

const lessons = new Map(
  (lessonsJson as unknown[]).map((l) => lessonSchema.parse(l)).map((l) => [l.lessonId, l]),
);
const exercises = (exercisesJson as unknown[]).map((e) => exerciseSchema.parse(e));
const byId = new Map(exercises.map((e) => [e.exerciseId, e]));
const of = (lessonId: string) => lessons.get(lessonId)!.exerciseIds.map((id) => byId.get(id)!);
const itemsOf = (unitId: string) =>
  (itemsJson as { learningItemId: string; unitId: string }[])
    .filter((l) => l.unitId === unitId)
    .map((l) => l.learningItemId);
const all = () => true;

describe('selection over the zz-synthetic course', () => {
  const earlier = ['l1', 'l2', 'l3', 'r1'].flatMap(of);
  const earlierItems = itemsOf('u1');

  it("u2's review: 3 of 10 from u1's installed packs, the rest from its own pool, playable as a session", () => {
    const history = [
      { learningItemId: 'li.wD', outcome: 'incorrect' as const, hlc: '000000000000001.00000.d' },
    ];
    const q = selectReview({
      pool: of('r2'),
      ranked: itemsOf('u2'),
      earlier,
      earlierRanked: rankWeakItems(history, earlierItems),
      count: 10,
      attemptNo: 0,
      playable: all,
    });
    expect(q).toHaveLength(10);
    const fromEarlier = q.filter((id) => !id.startsWith('r2.'));
    expect(fromEarlier).toHaveLength(3);
    // The weakest earlier item, D, comes back first in the earlier part.
    expect(byId.get(fromEarlier[0]!)!.practises).toContain('li.wD');
    let s = createLessonSession(lessons.get('r2')!, exercises, { queue: q });
    while (!s.isComplete()) s = s.submit(s.next()!.exerciseId, 'correct');
    expect(s.serialize().answered).toHaveLength(10);
  });

  it("with no earlier packs installed, u2's review is still full length from its own pool", () => {
    const q = selectReview({
      pool: of('r2'),
      ranked: itemsOf('u2'),
      earlier: [],
      earlierRanked: [],
      count: 10,
      attemptNo: 0,
      playable: all,
    });
    expect(q).toHaveLength(10);
    expect(q.every((id) => id.startsWith('r2.'))).toBe(true);
  });

  it("section a1's review covers both units", () => {
    const ranked = rankWeakItems([], [...itemsOf('u1'), ...itemsOf('u2')]);
    const q = selectSectionReview({
      pool: of('sr1'),
      rankedByUnit: [itemsOf('u1'), itemsOf('u2')],
      ranked,
      earlier: [],
      earlierRanked: [],
      count: 20,
      attemptNo: 0,
      playable: all,
    });
    expect(q).toHaveLength(20);
    const practised = new Set(q.flatMap((id) => byId.get(id)!.practises));
    expect(practised.has('li.wG')).toBe(true);
    expect(practised.has('li.wA')).toBe(true);
  });

  it('the jump-ahead test into a1b is 20 questions over u1 and u2', () => {
    const unitOf = Object.fromEntries(
      [...itemsOf('u1'), ...itemsOf('u2')].map((id) => [id, id === 'li.wG' ? 'u2' : 'u1']),
    );
    const q = selectJumpAhead({
      pool: of('j1b'),
      unitOf,
      completeUnits: new Set(),
      count: 20,
      attemptNo: 0,
      playable: all,
    });
    expect(q).toHaveLength(20);
    expect(q.some((id) => byId.get(id)!.practises.includes('li.wG'))).toBe(true);
  });
});
