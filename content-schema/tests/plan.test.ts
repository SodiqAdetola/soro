// T262 (TDD): the course plan schema and checkPlan (data-model.md "CoursePlan"; FR-087, FR-089,
// FR-104). One failing case per code; the same results for a Yoruba-shaped fixture and
// `zz-synthetic` (checkPlan reads no item text or language code).
import { describe, expect, it } from 'vitest';
import { designHash } from '../src/design-approval.ts';
import {
  SENTENCE_RULE_DEFAULTS,
  sentenceRulesFor,
  checkPlan,
  coursePlanSchema,
  planPersonalNamesSchema,
  type CoursePlan,
} from '../src/plan.ts';
import { planFixture, planSpine } from './plan-fixtures.ts';

type Plan = CoursePlan;
const unitAt = (p: Plan, s: number, u: number) => p.sections[s]!.units[u]!;

describe.each(['yo', 'zz-synthetic'])('checkPlan (%s-shaped)', (prefix) => {
  const li = (n: string) => `${prefix}.li.${n}`;
  const spine = planSpine(prefix);
  const plan = () => planFixture(prefix);
  const codes = (p: Plan, forApproval?: string) =>
    checkPlan(p, spine, forApproval ? { forApproval } : {}).map((v) => v.code);

  it('a conforming plan passes the schema and checkPlan, also for approval', () => {
    expect(coursePlanSchema.safeParse(plan()).success).toBe(true);
    expect(codes(plan())).toEqual([]);
    expect(codes(plan(), 's1')).toEqual([]);
    expect(codes(plan(), 's2')).toEqual([]);
  });

  it('a draft unit may have empty targetItems and keyPhraseIds', () => {
    const p = plan();
    Object.assign(unitAt(p, 1, 0), { targetItems: [], keyPhraseIds: [], recycledItems: [] });
    expect(coursePlanSchema.safeParse(p).success).toBe(true);
    expect(codes(p)).toEqual([]);
  });

  it('a plan covering only the first sections passes (as far as the course has reached)', () => {
    const p = plan();
    p.sections = p.sections.slice(0, 1);
    expect(codes(p)).toEqual([]);
  });

  describe('SYLLABUS_INCOMPLETE (only for the section being approved)', () => {
    it('a unit with no target item', () => {
      const p = plan();
      Object.assign(unitAt(p, 1, 0), { targetItems: [], keyPhraseIds: [] });
      expect(codes(p, 's2')).toContain('SYLLABUS_INCOMPLETE');
      expect(codes(p, 's1')).not.toContain('SYLLABUS_INCOMPLETE');
      expect(codes(p)).not.toContain('SYLLABUS_INCOMPLETE');
    });

    it('a unit with no key phrase', () => {
      const p = plan();
      unitAt(p, 0, 1).keyPhraseIds = [];
      expect(codes(p, 's1')).toContain('SYLLABUS_INCOMPLETE');
    });

    it('a unit after the course first with no recycled item', () => {
      const p = plan();
      unitAt(p, 1, 0).recycledItems = [];
      expect(codes(p, 's2')).toContain('SYLLABUS_INCOMPLETE');
    });

    it("the course's first unit needs no recycled item", () => {
      expect(unitAt(plan(), 0, 0).recycledItems).toEqual([]);
      expect(codes(plan(), 's1')).toEqual([]);
    });

    it('an unknown section to approve', () => {
      expect(codes(plan(), 'nope')).toContain('PLAN_SPINE_MISMATCH');
    });
  });

  describe('PLAN_SPINE_MISMATCH', () => {
    it('the wrong spine', () => {
      const p = plan();
      p.spineId = 'other-spine';
      expect(codes(p)).toContain('PLAN_SPINE_MISMATCH');
    });

    it('an unknown spine section', () => {
      const p = plan();
      p.sections[1]!.spineSectionId = 'nope';
      expect(codes(p)).toContain('PLAN_SPINE_MISMATCH');
    });

    it('a repeated spine section', () => {
      const p = plan();
      p.sections[1]!.spineSectionId = p.sections[0]!.spineSectionId;
      expect(codes(p)).toContain('PLAN_SPINE_MISMATCH');
    });

    it('sections out of spine order', () => {
      const p = plan();
      p.sections[0]!.order = 2;
      p.sections[1]!.order = 1;
      expect(codes(p)).toContain('PLAN_SPINE_MISMATCH');
    });
  });

  it('SPINE_UNIT_UNKNOWN: a unit names no spine unit of its section', () => {
    const p = plan();
    unitAt(p, 0, 1).spineUnitId = 'nope';
    expect(codes(p)).toContain('SPINE_UNIT_UNKNOWN');
  });

  it('SPINE_UNIT_TWICE: two units name the same spine unit', () => {
    const p = plan();
    unitAt(p, 0, 1).spineUnitId = unitAt(p, 0, 0).spineUnitId;
    expect(codes(p)).toContain('SPINE_UNIT_TWICE');
  });

  it('SPINE_ORDER: units out of spine order, or a spine unit skipped', () => {
    const p = plan();
    unitAt(p, 0, 0).order = 2;
    unitAt(p, 0, 1).order = 1;
    expect(codes(p)).toContain('SPINE_ORDER');
    const q = plan();
    q.sections[0]!.units = [unitAt(q, 0, 1)];
    unitAt(q, 0, 0).order = 1;
    unitAt(q, 0, 0).recycledItems = [];
    expect(codes(q)).toContain('SPINE_ORDER');
  });

  it('PLAN_ITEM_DUPLICATE: an item introduced twice', () => {
    const p = plan();
    unitAt(p, 1, 0).targetItems.push({ ...unitAt(p, 0, 0).targetItems[1]! });
    expect(codes(p)).toContain('PLAN_ITEM_DUPLICATE');
  });

  it('PREREQUISITE_LATER_UNIT: a prerequisite from a later unit, or none at all', () => {
    const p = plan();
    unitAt(p, 0, 0).targetItems[1]!.prerequisites = [li('d')];
    expect(codes(p)).toContain('PREREQUISITE_LATER_UNIT');
    const q = plan();
    unitAt(q, 0, 0).targetItems[1]!.prerequisites = [li('missing')];
    expect(codes(q)).toContain('PREREQUISITE_LATER_UNIT');
  });

  it("KEY_PHRASE_UNKNOWN: a key phrase that is not one of the unit's target items", () => {
    const p = plan();
    unitAt(p, 0, 1).keyPhraseIds = [li('a')];
    expect(codes(p)).toContain('KEY_PHRASE_UNKNOWN');
  });

  it('RECYCLE_INVALID: an item no earlier unit introduces, or listed twice', () => {
    const p = plan();
    unitAt(p, 0, 1).recycledItems = [li('d')];
    expect(codes(p)).toContain('RECYCLE_INVALID');
    const q = plan();
    unitAt(q, 0, 1).recycledItems = [li('c')]; // its own item
    expect(codes(q)).toContain('RECYCLE_INVALID');
    const r = plan();
    unitAt(r, 1, 0).recycledItems = [li('c'), li('c')];
    expect(codes(r)).toContain('RECYCLE_INVALID');
    const s = plan();
    unitAt(s, 0, 0).recycledItems = [li('a')];
    expect(codes(s)).toContain('RECYCLE_INVALID');
  });

  it('PHRASES_FIRST: the first item is not a phrase', () => {
    const p = plan();
    const u = unitAt(p, 0, 0);
    u.targetItems = [u.targetItems[2]!, u.targetItems[0]!, u.targetItems[1]!];
    expect(codes(p)).toContain('PHRASES_FIRST');
  });

  it('PHRASES_FIRST: fewer than half of the first unit are phrases', () => {
    const p = plan();
    const u = unitAt(p, 0, 0);
    u.targetItems = [
      u.targetItems[0]!,
      ...['x', 'y'].map((n) => ({
        learningItemId: li(n),
        kind: 'word' as const,
        gloss: n,
        prerequisites: [],
      })),
    ];
    u.keyPhraseIds = [li('a')];
    unitAt(p, 0, 1).recycledItems = [li('a')];
    expect(codes(p)).toContain('PHRASES_FIRST');
  });

  it('GRAMMAR_FIRST_UNIT: the first unit introduces a grammar point', () => {
    const p = plan();
    unitAt(p, 0, 0).targetItems.push({
      learningItemId: li('h'),
      kind: 'grammar',
      gloss: 'h',
      prerequisites: [],
    });
    expect(codes(p)).toContain('GRAMMAR_FIRST_UNIT');
  });

  it('GRAMMAR_ONLY: a unit introduces only grammar points', () => {
    const p = plan();
    const u = unitAt(p, 1, 0);
    u.targetItems = [{ learningItemId: li('d'), kind: 'grammar', gloss: 'd', prerequisites: [] }];
    expect(codes(p)).toContain('GRAMMAR_ONLY');
  });

  it('the phrases-first codes apply to a unit only once it has target items', () => {
    const p = plan();
    Object.assign(unitAt(p, 0, 0), { targetItems: [], keyPhraseIds: [] });
    Object.assign(unitAt(p, 0, 1), { targetItems: [], keyPhraseIds: [], recycledItems: [] });
    Object.assign(unitAt(p, 1, 0), { recycledItems: [] });
    expect(codes(p)).toEqual([]);
  });
});

describe('coursePlanSchema', () => {
  const p = () => planFixture('zz');

  it('refuses more than 8 key phrases', () => {
    const plan = p();
    plan.sections[0]!.units[0]!.keyPhraseIds = Array.from({ length: 9 }, (_, i) => `k${i}`);
    expect(coursePlanSchema.safeParse(plan).success).toBe(false);
  });

  it('lessonCount is 4–6, or 3 or 7 only with a note', () => {
    for (const [lessonCount, note, ok] of [
      [4, undefined, true],
      [6, undefined, true],
      [3, undefined, false],
      [7, undefined, false],
      [3, 'Short on purpose.', true],
      [7, 'Long on purpose.', true],
      [2, 'Too short.', false],
      [8, 'Too long.', false],
    ] as const) {
      const plan = p();
      Object.assign(plan.sections[0]!.units[0]!, { lessonCount, ...(note ? { note } : {}) });
      expect(coursePlanSchema.safeParse(plan).success, `${lessonCount} ${note}`).toBe(ok);
    }
  });

  it('refuses duplicate unit IDs and duplicate section orders', () => {
    const a = p();
    a.sections[1]!.units[0]!.unitId = 'u1';
    expect(coursePlanSchema.safeParse(a).success).toBe(false);
    const b = p();
    b.sections[1]!.order = 1;
    expect(coursePlanSchema.safeParse(b).success).toBe(false);
  });
});

describe('personal names (decided 2026-12-26)', () => {
  const parse = (pn: unknown) => planPersonalNamesSchema.safeParse(pn);

  it('accepts a list of unique NFC names, with approvals', () => {
    expect(parse({ names: ['Adé', 'Bísí'] }).success).toBe(true);
    expect(parse({ names: ['Adé', 'Bísí'] }).data?.approvals).toEqual([]);
  });

  it('refuses an empty list, a duplicate, and a name not in NFC', () => {
    expect(parse({ names: [] }).success).toBe(false);
    expect(parse({ names: ['Adé', 'Adé'] }).success).toBe(false);
    expect(parse({ names: ['Adé'] }).success).toBe(false);
    expect(parse({ names: ['Adé'], extra: 1 }).success).toBe(false);
  });
});

describe('sentence rules (2026-12-28)', () => {
  const p = () => planFixture('zz');

  it('default for every unit; the course overrides them, and a unit overrides the course', () => {
    const plan = p();
    const unit = plan.sections[0]!.units[0]!;
    expect(sentenceRulesFor(plan, unit)).toEqual(SENTENCE_RULE_DEFAULTS);
    expect(SENTENCE_RULE_DEFAULTS).toMatchObject({ target: 24, minPerItem: 3 });
    const course = { sentenceRules: { target: 30, minPeople: 2 } };
    expect(sentenceRulesFor(course, { sentenceRules: { target: 12 } })).toEqual({
      ...SENTENCE_RULE_DEFAULTS,
      target: 12,
      minPeople: 2,
    });
  });

  it('a plan that says nothing keeps its hash, so its approval stands', () => {
    const raw = JSON.parse(JSON.stringify(coursePlanSchema.parse(p())));
    const parsed = coursePlanSchema.parse(raw);
    expect(JSON.stringify(parsed)).not.toContain('sentenceRules');
    expect(designHash(parsed.sections[0]!)).toBe(designHash(raw.sections[0]));
    // Rules for the whole course leave the sections' hashes alone; a unit's own do not.
    const course = coursePlanSchema.parse({ ...raw, sentenceRules: { target: 30 } });
    expect(designHash(course.sections[0]!)).toBe(designHash(raw.sections[0]));
    raw.sections[0].units[0].sentenceRules = { target: 12 };
    expect(designHash(coursePlanSchema.parse(raw).sections[0]!)).not.toBe(
      designHash(parsed.sections[0]!),
    );
  });

  it('refuses an unknown rule or a target out of range', () => {
    for (const sentenceRules of [{ target: 0 }, { target: 61 }, { minSpeakers: 2 }]) {
      expect(coursePlanSchema.safeParse({ ...p(), sentenceRules }).success).toBe(false);
    }
  });
});
