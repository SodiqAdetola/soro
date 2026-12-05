// The Soro Score (T284; contracts/engine-api.md "Soro Score"; FR-100, SC-033): the sum of the
// points of the spine units completed, with the band it falls in. A unit is complete when its
// review node is complete, so adding a lesson to a completed unit never undoes it. Pure: it reads
// only completions (grow-only), so it never decreases and is the same for merged states in any
// order. Points and bands come from the spine, so a score means the same in every course.
import type { Band, CefrLevel } from '@soro/content-schema';

export type ScoreUnit = { unitId: string; reviewLessonId: string; points: number };

export function soroScore(args: {
  units: readonly ScoreUnit[];
  completed: ReadonlySet<string>;
  bands: readonly Band[];
}): { score: number; band: CefrLevel; completeUnits: string[] } {
  const done = args.units.filter((u) => args.completed.has(u.reviewLessonId));
  const score = done.reduce((n, u) => n + u.points, 0);
  const sorted = [...args.bands].sort((a, b) => a.fromScore - b.fromScore);
  const band = sorted.filter((b) => b.fromScore <= score).at(-1) ?? sorted[0];
  return { score, band: band?.cefrLevel ?? 'A1', completeUnits: done.map((u) => u.unitId) };
}
