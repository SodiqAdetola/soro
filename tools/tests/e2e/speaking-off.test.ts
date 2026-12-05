// T277 (TDD): every unit works with speaking off (FR-096, SC-032). The generated zz-synthetic
// course is built (so checkCurriculum's SPEAKING_DEPENDENT passes over it), then every pack is
// played to its end with speechSource 'none', at full length: core lessons, every review node and
// section review node with no earlier packs installed (its own pool alone must fill it), and the
// jump-ahead test.
import { verifyPack, type Exercise } from '@soro/content-schema';
import {
  createLessonSession,
  rankWeakItems,
  selectJumpAhead,
  selectReview,
  selectSectionReview,
} from '@soro/engine';
import { describe, expect, it } from 'vitest';
import { publicKeyFor } from '@soro/content-schema';
import { readPackDir } from '../../src/lib/pack-files.ts';
import { ALL_PACKS, designed, key, secretKey } from '../helpers/designed-course.ts';

describe('speaking off (T277; FR-096, SC-032)', () => {
  it('plays every lesson, review node, section review node and jump-ahead test to its end at full length', async () => {
    const d = designed();
    expect((await d.generate()).errors).toEqual([]);
    const built = await d.build();
    expect(built.errors).toEqual([]);
    expect(built.packs.map((p) => p.lessonId)).toEqual(ALL_PACKS);
    const notSpeaking = (e: Exercise) => e.modality !== 'speaking';
    for (const pack of built.packs) {
      const files = readPackDir(pack.dir);
      const text = (p: string) => new TextDecoder().decode(files.get(p)!);
      const v = verifyPack(
        JSON.parse(text('manifest.json')),
        text('manifest.sig'),
        files,
        [{ keyId: key.keyId, publicKey: publicKeyFor(secretKey) }],
        new Set(),
      );
      if (!v.ok) throw new Error(`${pack.lessonId}: ${JSON.stringify(v.error)}`);
      const { lesson, exercises, learningItems } = v.value.lesson;
      const items = learningItems.map((l) => l.learningItemId);
      const pool = exercises.filter((e) => lesson.exerciseIds.includes(e.exerciseId));
      const count = lesson.presentCount ?? 0;
      const base = { count, attemptNo: 0, playable: notSpeaking };
      const queue =
        lesson.kind === 'review'
          ? selectReview({
              ...base,
              pool,
              ranked: rankWeakItems([], items),
              earlier: [],
              earlierRanked: [],
            })
          : lesson.kind === 'sectionReview'
            ? selectSectionReview({
                ...base,
                pool,
                ranked: rankWeakItems([], items),
                rankedByUnit: [...new Set(learningItems.map((l) => l.unitId))].map((u) =>
                  learningItems.filter((l) => l.unitId === u).map((l) => l.learningItemId),
                ),
                earlier: [],
                earlierRanked: [],
              })
            : lesson.kind === 'jumpAhead'
              ? selectJumpAhead({
                  ...base,
                  pool,
                  unitOf: Object.fromEntries(
                    learningItems.map((l) => [l.learningItemId, l.unitId]),
                  ),
                  completeUnits: new Set(),
                })
              : undefined;
      if (queue) expect(queue, pack.lessonId).toHaveLength(count);
      let s = createLessonSession(lesson, exercises as Exercise[], {
        speechSource: 'none',
        ...(queue ? { queue } : {}),
      });
      const total = s.progress().total;
      if (!queue) expect(total, pack.lessonId).toBeGreaterThanOrEqual(10);
      for (let i = 0; i < 500 && !s.isComplete(); i++)
        s = s.submit(s.next()!.exerciseId, 'correct');
      expect(s.isComplete()).toBe(true);
      expect(s.serialize().answered, pack.lessonId).toHaveLength(queue ? count : total);
    }
  });
});
