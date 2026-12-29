// Sentence coverage on a made-up language (constitution Principle I): unlike Yoruba it has no
// spaces, three registers, a day of two parts and a reply that is not an echo. All of it is data.
import { languageProfileSchema, SENTENCE_RULE_DEFAULTS } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { registersConsistent, respectProblem, sentenceCoverage } from '../../src/index.ts';
import { zzProfileJson as base } from '../helpers/profiles.ts';

const group = (id: string, ...forms: string[]) => ({ id, description: id, forms });
const profile = languageProfileSchema.parse({
  ...(base as object),
  conversation: {
    people: [group('keeper', 'ק'), group('crowd', 'ר')],
    timesOfDay: [group('light', 'א'), group('dark', 'ב')],
    registers: [group('high', 'ק', 'אק'), group('middle', 'ר'), group('low', 'א')],
    replyRegisters: [{ description: 'low is answered high', to: 'low', with: 'high' }],
    replies: [{ description: 'light is answered with dark', to: ['א'], with: ['ב'] }],
  },
});
const items = ['א', 'ב', 'ק', 'ר'].map((f) => ({ learningItemId: f, forms: [f] }));
const cover = (texts: string[], p = profile) =>
  sentenceCoverage({
    rules: { ...SENTENCE_RULE_DEFAULTS, target: 3, minPerItem: 1, minExchanges: 1 },
    items,
    sentences: texts.map((text) => ({ text })),
    names: ['דן'],
    profile: p,
  });

describe('sentence coverage on a synthetic language', () => {
  it('reads registers, people, times and replies from the profile alone', () => {
    expect(registersConsistent('אק', profile)).toBe(true);
    expect(registersConsistent('קר', profile)).toBe(false);
    const c = cover(['אדן\nב', 'בק', 'ברר']);
    expect(c.people).toEqual({ found: ['דן', 'keeper', 'crowd'], min: 3 });
    expect(c.timesOfDay).toEqual({ found: ['light', 'dark'], min: 2 });
    expect(c.exchanges).toEqual({ count: 1, min: 1 });
    expect(c.gaps).toEqual([]);
    // The reply rule runs one way.
    expect(cover(['ב\nא']).exchanges.count).toBe(0);
  });

  it('takes who answers whom from the profile: here the other way round from Yoruba', () => {
    expect(respectProblem('א\nבק', profile)).toBeUndefined();
    expect(respectProblem('א\nבא', profile)).toBe('reply');
    // No rule for this register, and none against names.
    expect(respectProblem('ק\nק', profile)).toBeUndefined();
    expect(respectProblem('קדן', profile)).toBeUndefined();
  });

  it('a language with no conversation data is held to its items, names and target only', () => {
    const c = cover(['אדן', 'בק', 'ברר'], languageProfileSchema.parse(base));
    expect(c).toMatchObject({ timesOfDay: { min: 0 }, exchanges: { min: 0 }, gaps: [] });
  });
});
