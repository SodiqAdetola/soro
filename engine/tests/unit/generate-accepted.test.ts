// T254 (TDD): accepted answers in generation (data-model.md `Sentence.acceptedTargetItemIds`,
// `Sentence.acceptedMeaningItemIds`, `LearningItem.acceptedMeaningItemIds`; FR-019). An exercise's
// `accepted` list is the approved answers for its direction, de-duplicated after normalisation,
// main answer first, and each grades as correct end to end with validateAnswer.
import { describe, expect, it } from 'vitest';
import { generateExercises, type GenerateArgs } from '../../src/generate/index.ts';
import { fnv1a64 } from '../../src/generate/hash.ts';
import { loadProfile } from '../../src/profile/index.ts';
import { validateAnswer } from '../../src/index.ts';
import { generateInput } from '../helpers/generate.ts';
import { cloneJson, enProfileJson, yoProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const en = load(cloneJson(enProfileJson));
const LANGS = [
  {
    name: 'yo fixture profile',
    profile: load(cloneJson(yoProfileJson)),
    words: ['zá', 'vò', 'ké', 'pì', 'fú', 'mà'],
    join: ' ',
  },
  {
    name: 'zz-synthetic',
    profile: load(cloneJson(zzProfileJson)),
    words: ['אָ', 'בּ', 'ג', 'דָ', 'ה', 'וּ'],
    join: '',
  },
];

describe.each(LANGS)('accepted answers ($name)', (lang) => {
  function generated(over: (a: GenerateArgs) => Partial<GenerateArgs> = () => ({})) {
    const { args } = generateInput(lang, en);
    const r = generateExercises({ ...args, ...over(args) });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  }
  const withAlternatives = (a: GenerateArgs): Partial<GenerateArgs> => ({
    texts: {
      ...a.texts,
      'm.s1b': 'test one two and three',
      'm.s1dup': 'Test one, two three!', // the same as the main answer after normalisation
      't.s1b': `${a.texts['t.s1']}${lang.join}${a.texts['t.a']}`,
    },
    sources: a.sources.map((s) =>
      s.kind === 'sentence' && s.sentence.sentenceId === 's1'
        ? {
            kind: 'sentence',
            sentence: {
              ...s.sentence,
              acceptedMeaningItemIds: ['m.s1dup', 'm.s1b'],
              acceptedTargetItemIds: ['t.s1b'],
            },
          }
        : s,
    ),
  });
  const of = (list: ReturnType<typeof generated>, t: string, src: string) =>
    list.find(
      (e) =>
        e.generated!.templateId === t &&
        (e.generated!.sentenceId ?? e.generated!.learningItemIds[0]) === src,
    )!;

  it('to base: the main meaning first, then the other approved meanings, duplicates removed', () => {
    const e = of(generated(withAlternatives), 'translateToBase', 's1');
    expect(e.accepted.map((a) => a.itemId)).toEqual(['m.s1', 'm.s1b']);
  });

  it('to target: the main text first, then the other approved texts', () => {
    const e = of(generated(withAlternatives), 'translateToTarget', 's1');
    expect(e.accepted.map((a) => a.itemId)).toEqual(['t.s1', 't.s1b']);
  });

  it('an item’s other accepted meanings are accepted to base', () => {
    const e = of(generated(), 'translateToBase', 'li.ph');
    expect(e.accepted.map((a) => a.itemId)).toEqual(['m.ph']);
    // li.a accepts m.a2 as well; listenAndType of li.a accepts its form only.
    const listen = of(generated(), 'listenAndType', 'li.a');
    expect(listen.accepted.map((a) => a.itemId)).toEqual(['t.a']);
  });

  it('every accepted answer grades as correct with validateAnswer', () => {
    for (const e of generated(withAlternatives)) {
      if (e.type !== 'typeTranslation' && e.type !== 'typeWhatYouHear') continue;
      const toBase = e.direction === 'targetToBase';
      const profile = toBase ? en : lang.profile;
      for (const a of e.accepted) {
        const r = validateAnswer({
          input: a.text,
          accepted: e.accepted.map((x) => x.text),
          profile,
          strictness: {},
        });
        if (!('outcome' in r)) throw new Error('engine unavailable');
        expect(r.outcome).toBe('correct');
      }
    }
  });
});

describe('fnv1a64', () => {
  it('matches the FNV-1a 64-bit test vectors', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
  });
});
