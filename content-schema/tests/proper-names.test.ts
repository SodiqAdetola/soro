// Proper names (decided 2026-12-27): the language's characters, shown plain, spoken marked.
import { describe, expect, it } from 'vitest';
import { languageProfileSchema } from '../src/profile.ts';
import { displayForm, isProperNameWord, spokenForm, type ProperName } from '../src/proper-names.ts';
import { validProfile } from './fixtures.ts';

const N = (s: string) => s.normalize('NFC');
const NAMES: ProperName[] = [
  { display: 'Tola', spoken: N('Tọ́lá') },
  { display: 'Kemi', spoken: N('Kẹ́mi') },
  { display: 'Bisi', spoken: N('Bísí') },
];
/** A profile with tone (acute, grave, macron) and the dot below, as Yoruba's. */
const marked = () => ({
  ...validProfile(),
  dimensions: [
    {
      id: 'tone',
      labelKey: 'dimension.tone',
      kind: 'tone',
      marks: { combining: ['́', '̀', '̄'], unmarkedValue: 'mid' },
    },
    {
      id: 'underdot',
      labelKey: 'dimension.underdot',
      kind: 'letter',
      marks: { combining: ['̣'], baseLetters: ['e', 'o', 's'] },
    },
  ],
  inputEquivalences: [],
  speech: { ...validProfile().speech, stripDimensions: [] },
});
const parse = (properNames: unknown) =>
  languageProfileSchema.safeParse({ ...marked(), properNames });
const messages = (r: ReturnType<typeof parse>) =>
  r.success ? [] : r.error.issues.map((i) => i.message);

describe('properNames in a language profile', () => {
  it('accepts plain display forms with marked spoken forms', () => {
    expect(
      parse(NAMES.map((n, i) => ({ ...n, voiceKey: ['tola', 'kemi', 'bisi'][i] }))).success,
    ).toBe(true);
  });
  it('refuses a marked display form, a spoken form with other letters, and a repeated name', () => {
    expect(messages(parse([{ display: N('Bísí'), spoken: N('Bísí') }]))).toContain(
      'nameDisplayMarked',
    );
    expect(messages(parse([{ display: 'Bisi', spoken: N('Bọ́sí') }]))).toContain(
      'nameSpokenDiffers',
    );
    expect(messages(parse([NAMES[2], { display: 'bisi', spoken: 'bisi' }]))).toContain(
      'duplicateName',
    );
    expect(messages(parse([{ display: 'Ade Bisi', spoken: 'Ade Bisi' }]))).toContain('singleWord');
  });
});

describe('display and spoken forms', () => {
  it('speaks a name in its marked form, and only whole words', () => {
    expect(spokenForm(N('Orúkọ mi ni Bisi.'), NAMES)).toBe(N('Orúkọ mi ni Bísí.'));
    expect(spokenForm(N('Bisi àti Kemi'), NAMES)).toBe(N('Bísí àti Kẹ́mi'));
    expect(spokenForm('Bisiola', NAMES)).toBe('Bisiola');
    expect(spokenForm(N('Ẹ káàárọ̀'), NAMES)).toBe(N('Ẹ káàárọ̀'));
  });
  it('shows a name in its plain form, whatever its case', () => {
    expect(displayForm(N('Orúkọ mi ni Bísí'), NAMES)).toBe(N('Orúkọ mi ni Bisi'));
    expect(displayForm(N('bísí'), NAMES)).toBe('Bisi');
  });
  it('knows a name in either form', () => {
    expect(isProperNameWord('Bisi', NAMES)).toBe(true);
    expect(isProperNameWord(N('bísí'), NAMES)).toBe(true);
    expect(isProperNameWord('Ade', NAMES)).toBe(false);
  });
});
