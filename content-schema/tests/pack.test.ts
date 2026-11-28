// T017: pack manifest, pack lesson and course configuration schemas.
import { describe, expect, it } from 'vitest';
import { courseConfigSchema, packManifestSchema } from '../src/pack.ts';
import { clone, messages, validCourseConfig, validManifest } from './fixtures.ts';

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
  it('requires the course outline (decided 2026-11-28)', () => {
    const { outline: _o, ...noOutline } = validCourseConfig();
    expect(courseConfigSchema.safeParse(noOutline).success).toBe(false);
  });
  it('rejects an outline with duplicate unit orders', () => {
    const c = validCourseConfig();
    c.outline.units.push({ unitId: 'u2', order: 1, stage: 'mixed', lessons: ['l3'] });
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
