// T017: pack manifest, pack lesson and course configuration schemas.
import { describe, expect, it } from 'vitest';
import {
  courseConfigSchema,
  courseOutlineFrom,
  courseOutlineSchema,
  packLessonSchema,
  packManifestSchema,
} from '../src/pack.ts';
import { courseSchema } from '../src/course.ts';
import { lessonJson } from './pack-helpers.ts';
import {
  clone,
  messages,
  validCourseConfig,
  validLearningItem,
  validManifest,
  validOutline,
  validCourse,
  validTip,
} from './fixtures.ts';

const parse = (m: unknown) => packManifestSchema.safeParse(m);

describe('packManifestSchema (contracts/lesson-pack.md)', () => {
  it('accepts a valid manifest', () => {
    expect(parse(validManifest()).success).toBe(true);
  });

  it('only packFormat 1', () => {
    expect(parse({ ...validManifest(), packFormat: 2 }).success).toBe(false);
  });

  it('rejects any item whose status is not approved', () => {
    for (const status of ['in_review', 'drafted', 'withdrawn']) {
      const m = clone(validManifest());
      m.items[0]!.status = status;
      expect(parse(m).success).toBe(false);
    }
  });

  it('every item names the policy it was approved under (T170)', () => {
    const m = clone(validManifest());
    delete (m.items[0] as { policy?: unknown }).policy;
    expect(parse(m).success).toBe(false);
    const n = clone(validManifest());
    n.items[0]!.policy = { policyId: 'xx-test.approval', policyVersion: 0 };
    expect(parse(n).success).toBe(false);
  });

  it.each(['../etc/passwd', '/abs', 'media/../x', 'a\\b', 'media//x', './lesson.json'])(
    'rejects unsafe path %s',
    (path) => {
      const m = clone(validManifest());
      m.files[1]!.path = path;
      expect(messages(parse(m))).toContain('unsafePath');
    },
  );

  it('rejects bad hashes', () => {
    const m = clone(validManifest());
    m.files[0]!.sha256 = 'ABC';
    expect(parse(m).success).toBe(false);
  });

  it('requires lesson.json, unique paths and a matching totalBytes', () => {
    const a = clone(validManifest());
    a.files[0]!.path = 'other.json';
    expect(messages(parse(a))).toContain('lessonFileMissing');
    const b = clone(validManifest());
    b.files[1]!.path = 'lesson.json';
    expect(messages(parse(b))).toContain('duplicateFile');
    expect(messages(parse({ ...validManifest(), totalBytes: 1 }))).toContain('totalBytesMismatch');
  });
});

describe('courseConfigSchema (profiles and speech routing)', () => {
  const withSource = (source: string) => {
    const c = validCourseConfig();
    return { ...c, language: { ...c.language, speech: { source } } };
  };
  it.each(['platform', 'gatewayTranscribe', 'gatewayVerify', 'none'])(
    'accepts source %s',
    (source) => {
      expect(courseConfigSchema.safeParse(withSource(source)).success).toBe(true);
    },
  );
  it('rejects an unknown source', () => {
    expect(courseConfigSchema.safeParse(withSource('cloud')).success).toBe(false);
  });
  it('says whether the language has audio, true when absent (T234)', () => {
    const c = validCourseConfig();
    expect(courseConfigSchema.parse(c).language.audio).toBe(true);
    const off = { ...c, language: { ...c.language, audio: false } };
    expect(courseConfigSchema.parse(off).language.audio).toBe(false);
    expect(
      courseConfigSchema.safeParse({ ...c, language: { ...c.language, audio: 'no' } }).success,
    ).toBe(false);
  });
  it('requires the course outline (decided 2026-11-28)', () => {
    const { outline: _o, ...noOutline } = validCourseConfig();
    expect(courseConfigSchema.safeParse(noOutline).success).toBe(false);
  });
  it('rejects an outline with duplicate unit orders within a section', () => {
    const c = validCourseConfig();
    const u = c.outline.sections[0]!.units[0]!;
    c.outline.sections[0]!.units.push({ ...u, unitId: 'u2', lessons: ['l3'] });
    expect(courseConfigSchema.safeParse(c).success).toBe(false);
  });
  it('requires the target and the base-language profile', () => {
    const { baseLanguage: _b, ...noBase } = validCourseConfig();
    expect(courseConfigSchema.safeParse(noBase).success).toBe(false);
    const c = validCourseConfig();
    expect(
      courseConfigSchema.safeParse({ ...c, language: { speech: c.language.speech } }).success,
    ).toBe(false);
  });
});

describe('courseOutlineSchema (T193; sections and can-do text, amended 2026-11-29)', () => {
  it('accepts sections with units carrying canDo text', () => {
    expect(courseOutlineSchema.safeParse(validOutline()).success).toBe(true);
  });
  it('requires sections, not bare units', () => {
    expect(
      courseOutlineSchema.safeParse({
        courseVersion: '1.0.0',
        units: validOutline().sections[0]!.units,
      }).success,
    ).toBe(false);
  });
  it("requires each unit's canDo with item, version and text", () => {
    const o = validOutline();
    const { canDo: _c, ...u } = o.sections[0]!.units[0]!;
    o.sections[0]!.units[0] = u as never;
    expect(courseOutlineSchema.safeParse(o).success).toBe(false);
    const p = validOutline();
    p.sections[0]!.units[0]!.canDo = { itemId: 'en.cando.u1', version: 1, text: '' };
    expect(courseOutlineSchema.safeParse(p).success).toBe(false);
  });
  it('rejects non-NFC can-do text', () => {
    const o = validOutline();
    o.sections[0]!.units[0]!.canDo.text = 'e\u0301';
    expect(messages(courseOutlineSchema.safeParse(o))).toContain('notNfc');
  });
  it('rejects duplicate sections, units and lessons', () => {
    const o = validOutline();
    o.sections.push({ ...clone(o.sections[0]!), sectionId: 's2', order: 1 });
    const msgs = messages(courseOutlineSchema.safeParse(o));
    expect(msgs).toContain('duplicateSectionOrder');
    expect(msgs).toContain('duplicateUnit');
    expect(msgs).toContain('duplicateLesson');
  });
  it('never carries cefrRef (authors only)', () => {
    const o = validOutline();
    (o.sections[0]!.units[0] as Record<string, unknown>).cefrRef = 'CV2020 x';
    expect(courseOutlineSchema.safeParse(o).success).toBe(false);
  });
});

describe('packLessonSchema (T193; learning items and tips in lesson.json)', () => {
  it('carries learningItems and tips', () => {
    const l = { ...lessonJson(), learningItems: [validLearningItem()], tips: [validTip()] };
    const parsed = packLessonSchema.parse(l);
    expect(parsed.learningItems).toHaveLength(1);
    expect(parsed.tips).toHaveLength(1);
  });
  it('requires both arrays (they may be empty)', () => {
    const { learningItems: _l, ...noItems } = lessonJson();
    expect(packLessonSchema.safeParse(noItems).success).toBe(false);
    const { tips: _t, ...noTips } = lessonJson();
    expect(packLessonSchema.safeParse(noTips).success).toBe(false);
    expect(packLessonSchema.safeParse(lessonJson()).success).toBe(true);
  });
});

describe('outline unit shape (T271; contracts/lesson-pack.md, amended 2026-11-30 and 2026-12-04)', () => {
  it('carries key phrases, review nodes, section review nodes and jump-ahead tests', () => {
    const o = validOutline();
    Object.assign(o.sections[0]!, { reviewLessonId: 'sr1', jumpAheadLessonId: 'j1' });
    Object.assign(o.sections[0]!.units[0]!, { keyPhraseIds: ['li.one'], reviewLessonId: 'l2' });
    expect(courseOutlineSchema.safeParse(o).success).toBe(true);
    Object.assign(o.sections[0]!, { reviewLessonId: 'l1' });
    expect(messages(courseOutlineSchema.safeParse(o))).toContain('duplicateLesson');
  });

  it('courseOutlineFrom copies them from course.json', () => {
    const c = courseSchema.parse(validCourse());
    Object.assign(c.sections[0]!, { jumpAheadLessonId: 'j1' });
    const o = courseOutlineFrom(c, () => ({ version: 1, text: 'x' }));
    expect(o.sections[0]).toMatchObject({ reviewLessonId: 'sr1', jumpAheadLessonId: 'j1' });
    expect(o.sections[0]!.units[0]).toMatchObject({
      keyPhraseIds: ['li.one'],
      reviewLessonId: 'r1',
      lessons: ['l1', 'l2', 'r1'],
    });
  });
});
