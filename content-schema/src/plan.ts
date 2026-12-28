// The course plan (data-model.md "CoursePlan"; FR-087, FR-089, FR-104; T262). Authoring data in the
// private content repository, beside the course it designs: never packed, never shown to learners.
// Each plan section names one spine section, and each plan unit one spine unit, in spine order.
// The syllabus (target items, recycled items, key phrases, Tip topics) may be empty in a draft
// (T268 comes before T269); approving a section needs it complete (`SYLLABUS_INCOMPLETE`).
//
// `checkPlan` is pure and reads no item text or language code.
import { z } from 'zod';
import { idSchema, semverSchema } from './common.ts';
import { unitStageSchema } from './course.ts';
import { designApprovalSchema } from './design-approval.ts';
import { phrasesFirstViolations, type PhrasesFirstCode } from './phrases-first.ts';
import { spineUnitsInOrder, type Spine } from './spine.ts';

export const PLAN_MAX_KEY_PHRASES = 8;

const authoringText = z.string().trim().min(1).max(400);

export const planTargetItemSchema = z.strictObject({
  learningItemId: idSchema,
  kind: z.enum(['word', 'phrase', 'grammar']),
  /** The base-language meaning. */
  gloss: authoringText,
  /** The target-language form, where the maintainer fixes it; drafting uses it as given. */
  form: z.string().trim().min(1).max(400).optional(),
  prerequisites: z.array(idSchema).default([]),
  note: authoringText.optional(),
});

export const planTipSchema = z.strictObject({ tipId: idSchema, topic: authoringText });

/** What a unit's sentences should amount to (decided 2026-12-28), for any language. A plan may
 * change any of these for the course (`sentenceRules`) or one unit (its own `sentenceRules`). They
 * are applied by `sentenceRulesFor`, never written into the plan, so a plan that says nothing
 * keeps its hash and its approval. What each language offers (people, times of day, replies) comes
 * from its profile: a minimum is never more than the unit's items can express. */
export const SENTENCE_RULE_DEFAULTS = {
  /** Sentences per unit: enough for four lessons of 10 to 15 exercises. */
  target: 24,
  /** Different sentences each target item appears in. */
  minPerItem: 3,
  /** Different people addressed: characters by name, and the profile's `people`. */
  minPeople: 5,
  /** Different times of day (the profile's `timesOfDay`). */
  minTimesOfDay: 3,
  /** Two-line exchanges: a line and its reply. */
  minExchanges: 4,
} as const;
export const SENTENCE_TARGET_MAX = 60;

export const planSentenceRulesSchema = z.strictObject({
  target: z.int().min(1).max(SENTENCE_TARGET_MAX).optional(),
  minPerItem: z.int().min(1).max(10).optional(),
  minPeople: z.int().min(0).max(20).optional(),
  minTimesOfDay: z.int().min(0).max(20).optional(),
  minExchanges: z.int().min(0).max(SENTENCE_TARGET_MAX).optional(),
});
export type SentenceRules = { -readonly [K in keyof typeof SENTENCE_RULE_DEFAULTS]: number };

/** The rules for one unit: its own, else the course's, else the defaults. */
export function sentenceRulesFor(
  plan: { sentenceRules?: z.infer<typeof planSentenceRulesSchema> | undefined },
  unit: { sentenceRules?: z.infer<typeof planSentenceRulesSchema> | undefined },
): SentenceRules {
  const out: SentenceRules = { ...SENTENCE_RULE_DEFAULTS };
  for (const rules of [plan.sentenceRules, unit.sentenceRules]) {
    for (const k of Object.keys(out) as (keyof SentenceRules)[]) out[k] = rules?.[k] ?? out[k];
  }
  return out;
}

/** The target is "about" that many: a unit within a tenth of it has enough. */
export const enoughSentences = (target: number) => Math.ceil((target * 9) / 10);

export const planUnitSchema = z
  .strictObject({
    unitId: idSchema,
    order: z.int().min(1),
    spineUnitId: idSchema,
    stage: unitStageSchema,
    canDo: authoringText,
    scenario: authoringText,
    /** The syllabus, in teaching order. */
    targetItems: z.array(planTargetItemSchema).default([]),
    /** Items introduced by earlier plan units, in the order the maintainer wants them reused. */
    recycledItems: z.array(idSchema).default([]),
    keyPhraseIds: z.array(idSchema).max(PLAN_MAX_KEY_PHRASES).default([]),
    tips: z.array(planTipSchema).default([]),
    /** 4–6 core lessons; 3 or 7 only with a `note`. The review node is extra. */
    lessonCount: z.int().min(3).max(7),
    /** Only what differs from the course's sentence rules; changing it needs a new approval. */
    sentenceRules: planSentenceRulesSchema.optional(),
    note: authoringText.optional(),
  })
  .refine((u) => (u.lessonCount >= 4 && u.lessonCount <= 6) || u.note !== undefined, {
    message: 'lessonCountNeedsNote',
    path: ['lessonCount'],
  });

export const planSectionSchema = z.strictObject({
  sectionId: idSchema,
  order: z.int().min(1),
  spineSectionId: idSchema,
  units: z.array(planUnitSchema).min(1),
  approvals: z.array(designApprovalSchema).default([]),
});

const unique = (xs: readonly (string | number)[]) => new Set(xs).size === xs.length;

/** The personal names sentences may use (decided 2026-12-26): drafting offers these and no
 * others. Approved on its own, like a section (`approvals` holds the hash of the list without its
 * approvals), so an edit unapproves it. Each name is fully marked, in Unicode NFC. */
export const planPersonalNamesSchema = z.strictObject({
  names: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(40)
        .refine((n) => n === n.normalize('NFC'), { message: 'notNfc' }),
    )
    .min(1)
    .refine((ns) => unique(ns), { message: 'duplicateName' }),
  note: authoringText.optional(),
  approvals: z.array(designApprovalSchema).default([]),
});

export const coursePlanSchema = z
  .strictObject({
    courseId: idSchema,
    spineId: idSchema,
    version: semverSchema,
    personalNames: planPersonalNamesSchema.optional(),
    /** Only what differs from SENTENCE_RULE_DEFAULTS, for every unit. */
    sentenceRules: planSentenceRulesSchema.optional(),
    sections: z.array(planSectionSchema).min(1),
  })
  .superRefine((p, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: 'custom', message, path: ['sections'] });
    if (!unique(p.sections.map((s) => s.order))) issue('duplicateSectionOrder');
    if (!unique(p.sections.map((s) => s.sectionId))) issue('duplicateSection');
    if (!unique(p.sections.flatMap((s) => s.units.map((u) => u.unitId)))) issue('duplicateUnit');
    for (const s of p.sections) {
      if (!unique(s.units.map((u) => u.order))) issue('duplicateUnitOrder');
    }
  });

export type CoursePlan = z.infer<typeof coursePlanSchema>;
export type PlanSection = z.infer<typeof planSectionSchema>;
export type PlanUnit = z.infer<typeof planUnitSchema>;
export type PlanTargetItem = z.infer<typeof planTargetItemSchema>;
export type PlanPersonalNames = z.infer<typeof planPersonalNamesSchema>;

export type PlanViolationCode =
  | 'SYLLABUS_INCOMPLETE'
  | 'PLAN_SPINE_MISMATCH'
  | 'SPINE_UNIT_UNKNOWN'
  | 'SPINE_UNIT_TWICE'
  | 'SPINE_ORDER'
  | 'PLAN_ITEM_DUPLICATE'
  | 'PREREQUISITE_LATER_UNIT'
  | 'KEY_PHRASE_UNKNOWN'
  | 'RECYCLE_INVALID'
  | PhrasesFirstCode;

export type PlanViolation = {
  code: PlanViolationCode;
  sectionId?: string;
  unitId?: string;
  learningItemId?: string;
};

/** Plan units in course order (section `order`, then unit `order`), with their section. */
export function planUnitsInOrder(plan: Pick<CoursePlan, 'sections'>) {
  return [...plan.sections]
    .sort((a, b) => a.order - b.order)
    .flatMap((s) =>
      [...s.units]
        .sort((a, b) => a.order - b.order)
        .map((u) => ({ ...u, sectionId: s.sectionId, spineSectionId: s.spineSectionId })),
    );
}

export function checkPlan(
  plan: CoursePlan,
  spine: Spine,
  options: { forApproval?: string } = {},
): PlanViolation[] {
  const out: PlanViolation[] = [];
  if (plan.spineId !== spine.spineId) out.push({ code: 'PLAN_SPINE_MISMATCH' });

  // Sections: each names a known spine section, at most once, in spine order.
  const spineSectionOrder = new Map(spine.sections.map((s) => [s.spineSectionId, s.order]));
  const usedSections = new Set<string>();
  let lastOrder = -Infinity;
  for (const s of [...plan.sections].sort((a, b) => a.order - b.order)) {
    const order = spineSectionOrder.get(s.spineSectionId);
    if (order === undefined || usedSections.has(s.spineSectionId) || order <= lastOrder) {
      out.push({ code: 'PLAN_SPINE_MISMATCH', sectionId: s.sectionId });
    }
    usedSections.add(s.spineSectionId);
    if (order !== undefined) lastOrder = Math.max(lastOrder, order);
  }

  // Units: one per spine unit of their section, in spine order, with no spine unit skipped.
  const spineUnits = spineUnitsInOrder(spine);
  const spineIndex = new Map(spineUnits.map((u, i) => [u.spineUnitId, i]));
  const units = planUnitsInOrder(plan);
  const usedUnits = new Set<string>();
  let expected = 0;
  for (const u of units) {
    const i = spineIndex.get(u.spineUnitId);
    if (i === undefined || spineUnits[i]!.spineSectionId !== u.spineSectionId) {
      out.push({ code: 'SPINE_UNIT_UNKNOWN', sectionId: u.sectionId, unitId: u.unitId });
      continue;
    }
    if (usedUnits.has(u.spineUnitId)) {
      out.push({ code: 'SPINE_UNIT_TWICE', sectionId: u.sectionId, unitId: u.unitId });
      continue;
    }
    usedUnits.add(u.spineUnitId);
    if (i !== expected) out.push({ code: 'SPINE_ORDER', sectionId: u.sectionId, unitId: u.unitId });
    expected = Math.max(expected, i + 1);
  }

  // Items: each introduced once; prerequisites from the same unit or an earlier one; key phrases
  // among the unit's items; recycled items introduced by an earlier unit, each once.
  const unitOf = new Map<string, number>();
  units.forEach((u, idx) => {
    for (const t of u.targetItems) {
      if (unitOf.has(t.learningItemId)) {
        out.push({
          code: 'PLAN_ITEM_DUPLICATE',
          unitId: u.unitId,
          learningItemId: t.learningItemId,
        });
      } else unitOf.set(t.learningItemId, idx);
    }
  });
  units.forEach((u, idx) => {
    const v = (code: PlanViolationCode, learningItemId: string) =>
      out.push({ code, sectionId: u.sectionId, unitId: u.unitId, learningItemId });
    for (const t of u.targetItems) {
      for (const p of t.prerequisites) {
        const at = unitOf.get(p);
        if (at === undefined || at > idx) v('PREREQUISITE_LATER_UNIT', t.learningItemId);
      }
    }
    const own = new Set(u.targetItems.map((t) => t.learningItemId));
    for (const k of u.keyPhraseIds) if (!own.has(k)) v('KEY_PHRASE_UNKNOWN', k);
    const seen = new Set<string>();
    for (const r of u.recycledItems) {
      const at = unitOf.get(r);
      if (at === undefined || at >= idx || seen.has(r)) v('RECYCLE_INVALID', r);
      seen.add(r);
    }
  });

  // Useful phrases first (shared with checkCurriculum).
  const sectionOf = new Map(units.map((u) => [u.unitId, u.sectionId]));
  for (const p of phrasesFirstViolations(
    units.map((u, i) => ({ unitId: u.unitId, first: i === 0, items: u.targetItems })),
  )) {
    out.push({ ...p, sectionId: sectionOf.get(p.unitId)! });
  }

  // Approval: every unit of the section has a target item and a key phrase, and every unit after
  // the course's first has a recycled item.
  if (options.forApproval !== undefined) {
    if (!plan.sections.some((s) => s.sectionId === options.forApproval)) {
      out.push({ code: 'PLAN_SPINE_MISMATCH', sectionId: options.forApproval });
    }
    units.forEach((u, i) => {
      if (u.sectionId !== options.forApproval) return;
      if (!u.targetItems.length || !u.keyPhraseIds.length || (i > 0 && !u.recycledItems.length)) {
        out.push({ code: 'SYLLABUS_INCOMPLETE', sectionId: u.sectionId, unitId: u.unitId });
      }
    });
  }
  return out;
}
