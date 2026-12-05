// Inputs for the exercise generator (contracts/engine-api.md "Exercise generation"): a small
// approved set of learning items, sentences, texts and clips, built in memory so the same tests run
// in Hermes. Every word is made up; nothing here is real course content.
import type { LearningItem, Sentence } from '@soro/content-schema';
import type { LanguageProfile } from '../../src/index.ts';
import type { GenerateArgs } from '../../src/generate/index.ts';

export type Lang = { profile: LanguageProfile; words: string[]; join: string };

const li = (
  id: string,
  form: string,
  meaning: string,
  kind: LearningItem['kind'] = 'word',
  extra: Partial<LearningItem> = {},
): LearningItem => ({
  learningItemId: `li.${id}`,
  kind,
  unitId: 'u1',
  formItemIds: [form],
  meaningItemId: meaning,
  prerequisites: [],
  ...extra,
});

/** Six word items a–f and a phrase as sources (two more phrases in the pool), and three
 * sentences: s1 and s3 with 3 target tiles, s2 with 2. */
export function generateInput(
  target: Lang,
  base: LanguageProfile,
  over: Partial<GenerateArgs> = {},
) {
  const [a, b, c, d, e, f] = target.words as [string, string, string, string, string, string];
  const texts: Record<string, string> = {
    't.a': a,
    't.b': b,
    't.c': c,
    't.d': d,
    't.e': e,
    't.f': f,
    't.ph': [a, b].join(target.join),
    't.ph2': [c, d].join(target.join),
    't.ph3': [e, f].join(target.join),
    'm.a': 'test word a',
    'm.b': 'test word b',
    'm.c': 'test word c',
    'm.d': 'test word d',
    'm.e': 'test word e',
    'm.f': 'test word f',
    'm.ph': 'test phrase',
    'm.ph2': 'test phrase two',
    'm.ph3': 'test phrase three',
    'm.a2': 'test word a too',
    't.s1': [a, b, c].join(target.join),
    'm.s1': 'test one two three',
    't.s2': [d, e].join(target.join),
    'm.s2': 'test four five',
    't.s3': [f, a, d].join(target.join),
    'm.s3': 'test six one four',
    'b.six': 'six',
    'b.test': 'test',
    'b.one': 'one',
    'b.two': 'two',
    'b.three': 'three',
    'b.four': 'four',
    'b.five': 'five',
  };
  const clips: Record<string, string> = Object.fromEntries(
    Object.keys(texts)
      .filter((k) => k.startsWith('t.'))
      .map((k) => [k, `${k}.clip`]),
  );
  const items = [
    li('a', 't.a', 'm.a', 'word', { acceptedMeaningItemIds: ['m.a2'] }),
    li('b', 't.b', 'm.b'),
    li('c', 't.c', 'm.c'),
    li('d', 't.d', 'm.d'),
    li('e', 't.e', 'm.e'),
    li('f', 't.f', 'm.f'),
    li('ph', 't.ph', 'm.ph', 'phrase'),
  ];
  // Two more phrases, for distractors only (not sources of this lesson).
  const poolOnly = [li('ph2', 't.ph2', 'm.ph2', 'phrase'), li('ph3', 't.ph3', 'm.ph3', 'phrase')];
  const sentence = (
    id: string,
    words: string[],
    tiles: string[],
    baseTiles: string[],
  ): Sentence => ({
    sentenceId: id,
    unitId: 'u1',
    targetItemId: `t.${id}`,
    meaningItemId: `m.${id}`,
    acceptedTargetItemIds: [],
    acceptedMeaningItemIds: [],
    learningItemIds: words.map((w) => `li.${w}`),
    targetTileItemIds: tiles,
    baseTileItemIds: baseTiles,
  });
  const s1 = sentence(
    's1',
    ['a', 'b', 'c'],
    ['t.a', 't.b', 't.c'],
    ['b.test', 'b.one', 'b.two', 'b.three'],
  );
  const s2 = sentence('s2', ['d', 'e'], ['t.d', 't.e'], ['b.test', 'b.four', 'b.five']);
  const s3 = sentence(
    's3',
    ['f', 'a', 'd'],
    ['t.f', 't.a', 't.d'],
    ['b.test', 'b.six', 'b.one', 'b.four'],
  );
  const args: GenerateArgs = {
    lessonId: 'u1.l1',
    sources: [
      ...items.map((item) => ({ kind: 'item' as const, item })),
      { kind: 'sentence' as const, sentence: s1 },
      { kind: 'sentence' as const, sentence: s2 },
      { kind: 'sentence' as const, sentence: s3 },
    ],
    templates: ALL_TEMPLATES.map((templateId) => ({ templateId, version: 1 })),
    pool: [...items, ...poolOnly],
    texts,
    clips,
    profiles: { target: target.profile, base },
    audio: true,
    ...over,
  };
  return { args, items, s1, s2, s3, texts, clips };
}

export const ALL_TEMPLATES = [
  'translateToBase',
  'translateToTarget',
  'wordBankToBase',
  'wordBankToTarget',
  'listenAndType',
  'speak',
  'matchPairs',
  'chooseToBase',
  'chooseToTarget',
] as const;

/** A deterministic shuffle by a seed, for order-independence tests. */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
