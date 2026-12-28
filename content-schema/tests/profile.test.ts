// T013: LanguageProfile schema (data-model.md "LanguageProfile").
import { describe, expect, it } from 'vitest';
import { languageProfileSchema } from '../src/profile.ts';
import { clone, messages, validProfile } from './fixtures.ts';

const parse = (p: unknown) => languageProfileSchema.safeParse(p);

describe('languageProfileSchema', () => {
  it('accepts a valid profile', () => {
    expect(parse(validProfile()).success).toBe(true);
  });

  it.each([
    ['languageCode', 'Not A Tag'],
    ['version', '1.0'],
    ['script', 'latin'],
    ['direction', 'up'],
    ['segmentation', 'words'],
    ['reviewBaseline', ''],
    ['screenReaderLang', 'x'],
  ])('rejects an invalid %s', (field, value) => {
    expect(parse({ ...validProfile(), [field]: value }).success).toBe(false);
  });

  it('accepts zz-* synthetic codes and rtl / none', () => {
    const p = {
      ...validProfile(),
      languageCode: 'zz-synthetic',
      direction: 'rtl',
      segmentation: 'none',
    };
    expect(parse(p).success).toBe(true);
  });

  it('rejects unknown fields (strict)', () => {
    expect(parse({ ...validProfile(), tones: 3 }).success).toBe(false);
  });

  it.each(['tone', 'letter', 'length', 'custom'])('accepts dimension kind %s', (kind) => {
    const p = clone(validProfile());
    p.dimensions[0]!.kind = kind;
    expect(parse(p).success).toBe(true);
  });

  it('rejects an unknown dimension kind', () => {
    const p = clone(validProfile());
    p.dimensions[0]!.kind = 'gender';
    expect(parse(p).success).toBe(false);
  });

  it('rejects a mark that is not a single combining character', () => {
    for (const bad of ['a', '\u0301\u0300', '']) {
      const p = clone(validProfile());
      p.dimensions[0]!.marks.combining = [bad];
      expect(parse(p).success).toBe(false);
    }
  });

  it('rejects an empty marks list', () => {
    const p = clone(validProfile());
    p.dimensions[0]!.marks.combining = [];
    expect(parse(p).success).toBe(false);
  });

  it('rejects the same mark in two dimensions', () => {
    const p = clone(validProfile());
    p.dimensions[1]!.marks.combining = ['\u0301'];
    expect(messages(parse(p))).toContain('markInTwoDimensions');
  });

  it('rejects duplicate dimension ids', () => {
    const p = clone(validProfile());
    p.dimensions[1]!.id = 'tone';
    expect(messages(parse(p))).toContain('duplicateDimension');
  });

  it('toneBearing is optional, but needs at least one vowel', () => {
    const p = clone(validProfile());
    delete (p.dimensions[0] as { toneBearing?: unknown }).toneBearing;
    expect(parse(p).success).toBe(true);
    const q = clone(validProfile());
    q.dimensions[0]!.toneBearing!.vowels = [];
    expect(parse(q).success).toBe(false);
  });

  it('rejects non-NFC letters in toneBearing', () => {
    const p = clone(validProfile());
    p.dimensions[0]!.toneBearing!.vowels = ['o\u0323'];
    expect(messages(parse(p))).toContain('notNfc');
  });

  it('rejects an input equivalence for an undeclared dimension', () => {
    const p = clone(validProfile());
    p.inputEquivalences[0]!.dimension = 'length';
    expect(messages(parse(p))).toContain('unknownDimension');
  });

  it('rejects a non-NFC input equivalence', () => {
    const p = clone(validProfile());
    p.inputEquivalences[0]!.canonical = 'o\u0323';
    expect(messages(parse(p))).toContain('notNfc');
  });

  it('rejects speech.stripDimensions naming an undeclared dimension', () => {
    const p = clone(validProfile());
    p.speech.stripDimensions = ['vowelLength'];
    expect(messages(parse(p))).toContain('unknownDimension');
  });

  it('rejects speech thresholds outside 0..1', () => {
    const p = clone(validProfile());
    p.speech.defaultAcceptThreshold = 1.5;
    expect(parse(p).success).toBe(false);
  });

  it('requires a segmenter for custom segmentation, and only then', () => {
    expect(messages(parse({ ...validProfile(), segmentation: 'custom' }))).toContain(
      'segmenterRequired',
    );
    const withSeg = { strategy: 'separators', separators: ['\u1361'] };
    expect(parse({ ...validProfile(), segmentation: 'custom', segmenter: withSeg }).success).toBe(
      true,
    );
    expect(messages(parse({ ...validProfile(), segmenter: withSeg }))).toContain(
      'segmenterNotAllowed',
    );
  });

  it('allows a profile with no dimensions (a dimension can be omitted entirely)', () => {
    const p = {
      ...validProfile(),
      dimensions: [],
      inputEquivalences: [],
      speech: { ...validProfile().speech, stripDimensions: [] },
    };
    expect(parse(p).success).toBe(true);
  });

  describe('mark value labels (FR-030; decided 2026-11-28)', () => {
    const withTone = (marks: Record<string, unknown>) => {
      const p = validProfile();
      p.dimensions[0]!.marks = { ...p.dimensions[0]!.marks, ...marks };
      return p;
    };

    it('accepts locale keys for declared marks and for the unmarked value', () => {
      const p = withTone({
        valueLabelKeys: {
          '\u0301': 'dimensionValue.tone.high',
          '\u0300': 'dimensionValue.tone.low',
        },
        unmarkedLabelKey: 'dimensionValue.tone.mid',
      });
      expect(parse(p).success).toBe(true);
    });

    it('rejects a label for a mark the dimension does not declare', () => {
      const p = withTone({ valueLabelKeys: { '\u0323': 'dimensionValue.tone.dot' } });
      expect(messages(parse(p))).toContain('valueLabelForUndeclaredMark');
    });

    it('rejects a key that is not a single combining mark', () => {
      const p = withTone({ valueLabelKeys: { a: 'dimensionValue.tone.a' } });
      expect(parse(p).success).toBe(false);
    });

    it('rejects an unmarked label without an unmarked value', () => {
      const p = validProfile();
      p.dimensions[1]!.marks = { ...p.dimensions[1]!.marks, unmarkedLabelKey: 'x.y' } as never;
      expect(messages(parse(p))).toContain('unmarkedLabelWithoutValue');
    });
  });

  describe('conversation (2026-12-28)', () => {
    const group = (id: string, ...forms: string[]) => ({ id, description: id, forms });
    const withConversation = (conversation: unknown) => parse({ ...validProfile(), conversation });

    it('is optional, and each list defaults to none', () => {
      expect(parse(validProfile()).data?.conversation).toBeUndefined();
      expect(withConversation({}).data?.conversation).toEqual({
        people: [],
        timesOfDay: [],
        registers: [],
        replyRegisters: [],
        replies: [],
      });
    });

    it('refuses a repeated ID, a form in two registers, and a reply with no forms', () => {
      expect(messages(withConversation({ people: [group('a', 'x'), group('a', 'y')] }))).toContain(
        'duplicateId',
      );
      expect(
        messages(withConversation({ registers: [group('a', 'x'), group('b', 'X')] })),
      ).toContain('formInTwoRegisters');
      expect(
        messages(
          withConversation({
            registers: [group('a', 'x')],
            replyRegisters: [{ description: 'r', to: 'a', with: 'b' }],
          }),
        ),
      ).toContain('unknownRegister');
      expect(
        withConversation({ replies: [{ description: 'r', to: ['x'], with: [] }] }).success,
      ).toBe(false);
    });
  });
});
