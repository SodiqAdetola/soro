// The curriculum spine (data-model.md "Spine"; FR-086, FR-100, FR-102, FR-103; T261). One
// language-neutral spine serves every course: an ordered list of sections and units with can-do
// goals, scenario briefs, points and benchmarks, plus the course-wide settings (CEFR bands, the
// jump-ahead test and the section review). The real spine lives in the private content repository;
// the fixture spine is `content/fixtures/spine/spine.json`.
//
// `checkSpine` is pure. It never holds a language name: the caller passes the names of every
// language with a bundle as data, and a spine text field that contains one as a whole word is
// refused (`SPINE_NAMES_LANGUAGE`).
import { z } from 'zod';
import { idSchema, semverSchema } from './common.ts';
import { cefrLevelSchema, type CefrLevel } from './course.ts';
import { designApprovalSchema } from './design-approval.ts';

/** The benchmarks a spine unit may name (for coverage and ordering only; R-19, T210, T265). */
export const benchmarkSourceSchema = z.enum([
  'cefr-cv-2020',
  'bc-eaquals-core-inventory',
  'ncssfl-actfl-can-do',
]);

export const BENCHMARK_REF_MAX = 120;

/** A benchmark **names** a scale or heading, never its text. */
export const benchmarkSchema = z.strictObject({
  source: benchmarkSourceSchema,
  ref: z.string().min(1).max(BENCHMARK_REF_MAX),
});

const authoringText = z.string().trim().min(1).max(400);

export const spineUnitSchema = z.strictObject({
  /** Stable and never reused. */
  spineUnitId: idSchema,
  order: z.int().min(1),
  /** Authoring text in Soro's own words; learners see each course's own approved items. */
  canDo: authoringText,
  scenarioBrief: authoringText,
  points: z.int().min(1),
  benchmarks: z.array(benchmarkSchema).min(1),
});

export const spineSectionSchema = z.strictObject({
  spineSectionId: idSchema,
  order: z.int().min(1),
  cefrLevel: cefrLevelSchema,
  units: z.array(spineUnitSchema).min(1),
  approvals: z.array(designApprovalSchema).default([]),
});

export const bandSchema = z.strictObject({
  cefrLevel: cefrLevelSchema,
  fromScore: z.int().min(0),
});

export const jumpAheadSettingsSchema = z
  .strictObject({
    questions: z.int().min(10).max(30),
    passShare: z.number().min(0.5).max(1),
    minAnswered: z.int().min(1),
  })
  .refine((j) => j.minAnswered <= j.questions, {
    message: 'minAnsweredOverQuestions',
    path: ['minAnswered'],
  });

export const sectionReviewSettingsSchema = z.strictObject({
  questions: z.int().min(15).max(20),
});

export const spineSettingsSchema = z.strictObject({
  bands: z.array(bandSchema).min(1),
  jumpAhead: jumpAheadSettingsSchema,
  sectionReview: sectionReviewSettingsSchema,
  approvals: z.array(designApprovalSchema).default([]),
});

export const spineSchema = z.strictObject({
  spineId: idSchema,
  version: semverSchema,
  sections: z.array(spineSectionSchema).min(1),
  settings: spineSettingsSchema,
});

export type Spine = z.infer<typeof spineSchema>;
export type SpineSection = z.infer<typeof spineSectionSchema>;
export type SpineUnit = z.infer<typeof spineUnitSchema>;
export type SpineSettings = z.infer<typeof spineSettingsSchema>;
export type Band = z.infer<typeof bandSchema>;

export type SpineViolationCode =
  | 'SPINE_DUPLICATE'
  | 'SPINE_CEFR_ORDER'
  | 'BAND_INVALID'
  | 'SPINE_NAMES_LANGUAGE'
  | 'SPINE_UNIT_REMOVED'
  | 'SPINE_POINTS_LOWERED'
  | 'BAND_RAISED';

export type SpineViolation = {
  code: SpineViolationCode;
  spineSectionId?: string;
  spineUnitId?: string;
  cefrLevel?: CefrLevel;
  /** The field, for SPINE_NAMES_LANGUAGE. */
  field?: string;
};

export type SpineCheckOptions = {
  /** The names of every language with a bundle (data from the caller, never from code). */
  languageNames: readonly string[];
  /** The last released version, to check FR-100 (released units and scores never get worse). */
  previous?: Spine | undefined;
};

const LEVELS = cefrLevelSchema.options;

/** Sections in `order`, then units in `order`. */
export function spineUnitsInOrder(spine: Pick<Spine, 'sections'>): (SpineUnit & {
  spineSectionId: string;
  cefrLevel: CefrLevel;
})[] {
  return [...spine.sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((s) =>
      [...s.units]
        .sort((a, b) => a.order - b.order)
        .map((u) => ({ ...u, spineSectionId: s.spineSectionId, cefrLevel: s.cefrLevel })),
    );
}

/** Lowercase, without combining marks, so "Synthétic" matches "synthetic". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameMatcher(names: readonly string[]): ((text: string) => boolean) | undefined {
  const folded = [...new Set(names.map(fold).filter((n) => n.trim().length > 0))];
  if (!folded.length) return undefined;
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${folded.map(escape).join('|')})(?![\\p{L}\\p{N}])`,
    'u',
  );
  return (text) => re.test(fold(text));
}

/** The spine rules that a schema cannot express. Returns every violation; empty means it passes. */
export function checkSpine(spine: Spine, options: SpineCheckOptions): SpineViolation[] {
  const out: SpineViolation[] = [];

  // Unique section IDs and orders, unit orders within a section, and unit IDs across the spine.
  const dup = <T>(xs: readonly T[]) => new Set(xs).size !== xs.length;
  if (dup(spine.sections.map((s) => s.order)) || dup(spine.sections.map((s) => s.spineSectionId))) {
    out.push({ code: 'SPINE_DUPLICATE' });
  }
  for (const s of spine.sections) {
    if (dup(s.units.map((u) => u.order))) {
      out.push({ code: 'SPINE_DUPLICATE', spineSectionId: s.spineSectionId });
    }
  }
  const seen = new Set<string>();
  for (const u of spine.sections.flatMap((s) => s.units)) {
    if (seen.has(u.spineUnitId)) out.push({ code: 'SPINE_DUPLICATE', spineUnitId: u.spineUnitId });
    seen.add(u.spineUnitId);
  }

  // CEFR levels never decrease in section order.
  let highest = -1;
  for (const s of [...spine.sections].sort((a, b) => a.order - b.order)) {
    const level = LEVELS.indexOf(s.cefrLevel);
    if (level < highest) out.push({ code: 'SPINE_CEFR_ORDER', spineSectionId: s.spineSectionId });
    highest = Math.max(highest, level);
  }

  // Bands: the first starts at 0; levels and fromScore strictly increase; each is reachable from
  // the points of the units below its level.
  const units = spineUnitsInOrder(spine);
  const pointsBelow = (level: CefrLevel) =>
    units
      .filter((u) => LEVELS.indexOf(u.cefrLevel) < LEVELS.indexOf(level))
      .reduce((n, u) => n + u.points, 0);
  spine.settings.bands.forEach((b, i) => {
    const prev = spine.settings.bands[i - 1];
    const bad =
      (i === 0 && b.fromScore !== 0) ||
      (prev !== undefined &&
        (LEVELS.indexOf(b.cefrLevel) <= LEVELS.indexOf(prev.cefrLevel) ||
          b.fromScore <= prev.fromScore)) ||
      b.fromScore > pointsBelow(b.cefrLevel);
    if (bad) out.push({ code: 'BAND_INVALID', cefrLevel: b.cefrLevel });
  });

  // No language is named in any text field.
  const names = nameMatcher(options.languageNames);
  if (names) {
    for (const u of units) {
      const fields: [string, string][] = [
        ['canDo', u.canDo],
        ['scenarioBrief', u.scenarioBrief],
        ...u.benchmarks.map((b, i): [string, string] => [`benchmarks.${i}.ref`, b.ref]),
      ];
      for (const [field, text] of fields) {
        if (names(text)) {
          out.push({
            code: 'SPINE_NAMES_LANGUAGE',
            spineSectionId: u.spineSectionId,
            spineUnitId: u.spineUnitId,
            field,
          });
        }
      }
    }
  }

  // Against the last released version (FR-100): released units stay, points never fall, and
  // band thresholds never rise.
  const previous = options.previous;
  if (previous) {
    const now = new Map(units.map((u) => [u.spineUnitId, u]));
    for (const p of spineUnitsInOrder(previous)) {
      const n = now.get(p.spineUnitId);
      if (!n) out.push({ code: 'SPINE_UNIT_REMOVED', spineUnitId: p.spineUnitId });
      else if (n.points < p.points)
        out.push({ code: 'SPINE_POINTS_LOWERED', spineUnitId: p.spineUnitId });
    }
    for (const pb of previous.settings.bands) {
      const nb = spine.settings.bands.find((b) => b.cefrLevel === pb.cefrLevel);
      if (nb && nb.fromScore > pb.fromScore) {
        out.push({ code: 'BAND_RAISED', cefrLevel: pb.cefrLevel });
      }
    }
  }
  return out;
}
