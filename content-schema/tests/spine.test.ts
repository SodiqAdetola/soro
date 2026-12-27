// T261: the spine schema and checkSpine (data-model.md "Spine"; FR-086, FR-100, FR-102, FR-103).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSpine, spineSchema, type Spine } from '../src/spine.ts';
import { spineFixture } from './spine-fixtures.ts';

// Names of languages with bundles: data passed in by the caller, as the CLI does.
const NAMES = ['zz-synthetic', 'Synthetic'];
const codes = (s: Spine, previous?: Spine) =>
  checkSpine(s, { languageNames: NAMES, previous }).map((v) => v.code);
const parse = (v: unknown) => spineSchema.safeParse(v);

describe('spineSchema', () => {
  it('accepts a conforming spine', () => {
    expect(parse(spineFixture()).success).toBe(true);
  });

  it('accepts the fixture spine on disk, which passes checkSpine', () => {
    const file = path.resolve(__dirname, '../../content/fixtures/spine/spine.json');
    const spine = spineSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(spine.sections).toHaveLength(2);
    expect(checkSpine(spine, { languageNames: NAMES })).toEqual([]);
  });

  it('needs at least one benchmark per unit', () => {
    const s = spineFixture();
    s.sections[0]!.units[0]!.benchmarks = [];
    expect(parse(s).success).toBe(false);
  });

  it('refuses an unknown benchmark source and a ref over 120 characters', () => {
    const a = spineFixture();
    (a.sections[0]!.units[0]!.benchmarks[0] as { source: string }).source = 'other';
    expect(parse(a).success).toBe(false);
    const b = spineFixture();
    b.sections[0]!.units[0]!.benchmarks[0]!.ref = 'x'.repeat(121);
    expect(parse(b).success).toBe(false);
  });

  it('needs integer points of at least 1', () => {
    for (const points of [0, 1.5]) {
      const s = spineFixture();
      s.sections[0]!.units[0]!.points = points;
      expect(parse(s).success).toBe(false);
    }
  });

  it.each([
    [{ questions: 9, passShare: 0.85, minAnswered: 5 }],
    [{ questions: 31, passShare: 0.85, minAnswered: 5 }],
    [{ questions: 20, passShare: 0.49, minAnswered: 10 }],
    [{ questions: 20, passShare: 1.01, minAnswered: 10 }],
    [{ questions: 20, passShare: 0.85, minAnswered: 0 }],
    [{ questions: 20, passShare: 0.85, minAnswered: 21 }],
  ])('refuses jumpAhead %j', (jumpAhead) => {
    const s = spineFixture();
    s.settings.jumpAhead = jumpAhead;
    expect(parse(s).success).toBe(false);
  });

  it.each([14, 21])('refuses sectionReview.questions %i (15–20)', (questions) => {
    const s = spineFixture();
    s.settings.sectionReview = { questions };
    expect(parse(s).success).toBe(false);
  });

  it('accepts sectionReview.questions at 15 and 20', () => {
    for (const questions of [15, 20]) {
      const s = spineFixture();
      s.settings.sectionReview = { questions };
      expect(parse(s).success).toBe(true);
    }
  });
});

describe('checkSpine', () => {
  it('passes a conforming spine', () => {
    expect(codes(spineFixture())).toEqual([]);
  });

  it('SPINE_DUPLICATE: a repeated section order, unit order or unit ID', () => {
    const a = spineFixture();
    a.sections[1]!.order = 1;
    expect(codes(a)).toContain('SPINE_DUPLICATE');
    const b = spineFixture();
    b.sections[0]!.units[1]!.order = 1;
    expect(codes(b)).toContain('SPINE_DUPLICATE');
    const c = spineFixture();
    c.sections[1]!.units[0]!.spineUnitId = c.sections[0]!.units[0]!.spineUnitId;
    expect(codes(c)).toContain('SPINE_DUPLICATE');
  });

  it('SPINE_CEFR_ORDER: a level that decreases in section order', () => {
    const s = spineFixture();
    s.sections[0]!.cefrLevel = 'A2';
    s.sections[1]!.cefrLevel = 'A1';
    expect(codes(s)).toContain('SPINE_CEFR_ORDER');
  });

  it('BAND_INVALID: the first band must start at 0', () => {
    const s = spineFixture();
    s.settings.bands[0]!.fromScore = 5;
    expect(codes(s)).toContain('BAND_INVALID');
  });

  it('BAND_INVALID: fromScore must strictly increase with the level', () => {
    const s = spineFixture();
    s.settings.bands[1]!.fromScore = 0;
    expect(codes(s)).toContain('BAND_INVALID');
    const t = spineFixture();
    t.settings.bands = [
      { cefrLevel: 'A2', fromScore: 0 },
      { cefrLevel: 'A1', fromScore: 20 },
    ];
    expect(codes(t)).toContain('BAND_INVALID');
  });

  it('BAND_INVALID: a band must be reachable from the points below its level', () => {
    const s = spineFixture();
    // A1 units total 20 points, so A2 can start at 20 but not 21.
    s.settings.bands[1]!.fromScore = 21;
    expect(codes(s)).toContain('BAND_INVALID');
  });

  it('SPINE_NAMES_LANGUAGE: a text field naming a bundled language as a whole word', () => {
    const s = spineFixture();
    s.sections[0]!.units[0]!.canDo = 'Can greet someone in zz-synthetic.';
    const v = checkSpine(s, { languageNames: NAMES });
    expect(v).toContainEqual(
      expect.objectContaining({ code: 'SPINE_NAMES_LANGUAGE', spineUnitId: 'sp.u1' }),
    );
    const t = spineFixture();
    t.sections[0]!.units[1]!.scenarioBrief = 'A SYNTHETIC market.';
    expect(codes(t)).toContain('SPINE_NAMES_LANGUAGE');
    const r = spineFixture();
    r.sections[0]!.units[0]!.benchmarks[0]!.ref = 'Synthetic heading';
    expect(codes(r)).toContain('SPINE_NAMES_LANGUAGE');
  });

  it('SPINE_NAMES_LANGUAGE ignores marks and only matches whole words', () => {
    const s = spineFixture();
    s.sections[0]!.units[0]!.canDo = 'Can describe synthetically made things.';
    expect(codes(s)).toEqual([]);
    const t = spineFixture();
    t.sections[0]!.units[0]!.canDo = 'Can speak Sŷnthétic.';
    expect(codes(t)).toContain('SPINE_NAMES_LANGUAGE');
  });

  it('names no language in code: with no names given, nothing is matched', () => {
    const s = spineFixture();
    s.sections[0]!.units[0]!.canDo = 'Can greet someone in zz-synthetic.';
    expect(checkSpine(s, { languageNames: [] })).toEqual([]);
  });

  describe('against the previous released version (FR-100)', () => {
    it('SPINE_UNIT_REMOVED: a released unit is removed', () => {
      const prev = spineFixture();
      const next = spineFixture();
      next.sections[1]!.units = [
        { ...next.sections[1]!.units[0]!, spineUnitId: 'sp.u9', order: 1 },
      ];
      expect(codes(next, prev)).toContain('SPINE_UNIT_REMOVED');
    });

    it('SPINE_POINTS_LOWERED: a unit has fewer points', () => {
      const prev = spineFixture();
      const next = spineFixture();
      next.sections[0]!.units[0]!.points = 9;
      expect(codes(next, prev)).toContain('SPINE_POINTS_LOWERED');
      const raised = spineFixture();
      raised.sections[0]!.units[0]!.points = 11;
      expect(codes(raised, prev)).toEqual([]);
    });

    it('BAND_RAISED: a band starts higher', () => {
      const prev = spineFixture();
      const next = spineFixture();
      next.settings.bands[1]!.fromScore = 19;
      expect(codes(next, prev)).toEqual([]);
      const raised = spineFixture();
      raised.sections[0]!.units[0]!.points = 12;
      raised.settings.bands[1]!.fromScore = 21;
      expect(codes(raised, prev)).toContain('BAND_RAISED');
    });

    it('adding units is allowed', () => {
      const prev = spineFixture();
      const next = spineFixture();
      next.sections[1]!.units.push({
        ...next.sections[1]!.units[0]!,
        spineUnitId: 'sp.u4',
        order: 2,
      });
      expect(codes(next, prev)).toEqual([]);
    });
  });
});
