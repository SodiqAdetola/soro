// T020, T021: every committed bundle profile validates against the LanguageProfile schema (T013).
// Profiles live in their language bundles (T164; contracts/language-bundle.md).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { languageProfileSchema } from '../src/profile.ts';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../content/languages');
/** Bundle directories that have a profile, named like the old profile files for readability. */
const files = readdirSync(dir)
  .filter((d) => existsSync(path.join(dir, d, 'profile.json')))
  .map((d) => `${d}.json`);
const load = (f: string) =>
  JSON.parse(readFileSync(path.join(dir, f.replace(/\.json$/, ''), 'profile.json'), 'utf8'));

describe('content/languages/*/profile.json', () => {
  it('includes yo, zz-synthetic and the base language en', () => {
    expect(files.sort()).toEqual(
      expect.arrayContaining(['en.json', 'yo.json', 'zz-synthetic.json']),
    );
  });

  it('en is a base-language profile: Latin, LTR, space-segmented, no dimensions (2026-11-28)', () => {
    const en = languageProfileSchema.parse(load('en.json'));
    expect([en.script, en.direction, en.segmentation]).toEqual(['Latn', 'ltr', 'space']);
    expect(en.dimensions).toEqual([]);
    expect(en.inputEquivalences).toEqual([]);
  });

  it.each(files)('%s validates and is named after its languageCode', (f) => {
    const result = languageProfileSchema.safeParse(load(f));
    expect(result.error?.issues ?? []).toEqual([]);
    expect(`${result.data?.languageCode}.json`).toBe(f);
  });

  it('zz-synthetic differs from yo on every axis (Principle II)', () => {
    const yo = languageProfileSchema.parse(load('yo.json'));
    const zz = languageProfileSchema.parse(load('zz-synthetic.json'));
    expect(zz.script).not.toBe(yo.script);
    expect(zz.direction).toBe('rtl');
    expect(zz.segmentation).toBe('none');
    expect(zz.dimensions.map((d) => d.kind).sort()).toEqual(['custom', 'length']);
    const yoMarks = new Set(yo.dimensions.flatMap((d) => d.marks.combining));
    for (const m of zz.dimensions.flatMap((d) => d.marks.combining))
      expect(yoMarks.has(m)).toBe(false);
    expect(zz.dimensions.map((d) => d.id)).not.toEqual(expect.arrayContaining(['tone']));
  });

  it('yo matches FR-050', () => {
    const yo = languageProfileSchema.parse(load('yo.json'));
    expect([yo.script, yo.direction, yo.segmentation]).toEqual(['Latn', 'ltr', 'space']);
    const tone = yo.dimensions.find((d) => d.kind === 'tone')!;
    expect(tone.marks.combining).toEqual(['\u0301', '\u0300', '\u0304']);
    expect(tone.marks.unmarkedValue).toBe('mid');
    expect(tone.toneBearing).toEqual({
      vowels: ['a', 'e', '\u1EB9', 'i', 'o', '\u1ECD', 'u'],
      syllabicNasals: ['n', 'm'],
    });
    const dot = yo.dimensions.find((d) => d.id === 'underdot')!;
    // The vertical line below (U+0329) is an older form of the dot, accepted in typed answers and
    // never used in content (T159, 2026-12-04).
    expect(dot.marks).toEqual({
      combining: ['\u0323', '\u0329'],
      baseLetters: ['e', 'o', 's'],
      valueLabelKeys: {
        '\u0323': 'dimensionValue.underdot.dot',
        '\u0329': 'dimensionValue.underdot.line',
      },
    });
    // Value names for screen-reader feedback (FR-030; 2026-11-28): acute high, grave low, mid
    // unmarked, and the macron that marks mid on syllabic nasals (T159, 2026-12-04).
    expect(tone.marks.valueLabelKeys).toEqual({
      '\u0301': 'dimensionValue.tone.high',
      '\u0300': 'dimensionValue.tone.low',
      '\u0304': 'dimensionValue.tone.mid',
    });
    expect(tone.marks.unmarkedLabelKey).toBe('dimensionValue.tone.mid');
    expect(yo.inputEquivalences.map((e) => [e.typed, e.canonical])).toEqual([
      ['o', '\u1ECD'],
      ['e', '\u1EB9'],
      ['s', '\u1E63'],
      ['sh', '\u1E63'],
    ]);
    expect(yo.speech.stripDimensions).toEqual(['tone']);
    expect(yo.reviewBaseline).toBe('Standard Yoruba (Nigerian standard orthography)');
    expect(yo.screenReaderLang).toBe('yo');
  });
});
