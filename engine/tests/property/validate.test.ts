// T053 (TDD): property tests for validateAnswer (contracts/engine-api.md guarantees), run against
// the Yoruba profile and the synthetic test language.
// Strings are written with \u escapes so the source file's own normalisation cannot affect them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadProfile } from '../../src/profile/index.ts';
import {
  validateAnswer,
  type LanguageProfile,
  type Strictness,
  type StrictnessLevel,
  type ValidationResult,
} from '../../src/index.ts';
import { cloneJson, yoProfileJson, zzProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

type Lang = { name: string; profile: LanguageProfile; bases: string[]; marks: string[] };

const LANGS: Lang[] = [
  {
    name: 'yo',
    profile: load(cloneJson(yoProfileJson)),
    bases: ['a', 'e', 'i', 'o', 'u', 'n', 'm', 's', 'k', 'd', 'b', 'O', 'E', 'S', '.', ','],
    marks: ['\u0301', '\u0300', '\u0323', '\u0304'],
  },
  {
    name: 'zz-synthetic',
    profile: load(cloneJson(zzProfileJson)),
    bases: ['\u05D0', '\u05D1', '\u05D2', '\u05DB', '\u05E4', '\u05DE'],
    marks: ['\u05B8', '\u05BC', '\u05B4'],
  },
];

const LEVELS: StrictnessLevel[] = ['strict', 'lenient', 'ignore'];

function arbitraries(lang: Lang) {
  const cluster = fc
    .tuple(fc.constantFrom(...lang.bases), fc.subarray(lang.marks, { maxLength: 2 }))
    .map(([b, ms]) => b + ms.join(''));
  const word = fc.array(cluster, { minLength: 1, maxLength: 5 }).map((cs) => cs.join(''));
  const phrase = fc.array(word, { minLength: 1, maxLength: 3 }).map((ws) => ws.join(' '));
  const strictness = fc
    .tuple(...lang.profile.dimensions.map(() => fc.constantFrom(...LEVELS)))
    .map((levels) =>
      Object.fromEntries(lang.profile.dimensions.map((d, i) => [d.id, levels[i]])),
    ) as fc.Arbitrary<Strictness>;
  return { phrase, strictness };
}

const run = (
  lang: Lang,
  input: string,
  accepted: string[],
  strictness: Strictness,
): ValidationResult => {
  const r = validateAnswer({ input, accepted, profile: lang.profile, strictness });
  if (!('outcome' in r)) throw new Error(`engine unavailable: ${r.reason}`);
  return r;
};

const nfc = (s: string) => s.normalize('NFC');
const nfd = (s: string) => s.normalize('NFD');

const declaredMarks = (p: LanguageProfile) =>
  new Set(p.dimensions.flatMap((d) => d.marks.combining));
const stripDeclaredMarks = (p: LanguageProfile, s: string) => {
  const marks = declaredMarks(p);
  return nfc([...nfd(s)].filter((c) => !marks.has(c)).join(''));
};

for (const lang of LANGS) {
  const { phrase, strictness } = arbitraries(lang);
  const dimIds = new Set(lang.profile.dimensions.map((d) => d.id));

  describe(`validateAnswer properties (${lang.name})`, () => {
    it('gives the same result for NFC and NFD forms of the same input', () => {
      fc.assert(
        fc.property(phrase, phrase, strictness, (input, expected, s) => {
          const accepted = [nfc(expected)];
          expect(run(lang, nfd(input), accepted, s)).toEqual(run(lang, nfc(input), accepted, s));
        }),
      );
    });

    it('gives the same outcome and differences for NFC and NFD forms of the accepted answers', () => {
      fc.assert(
        fc.property(phrase, phrase, strictness, (input, expected, s) => {
          const a = run(lang, input, [nfc(expected)], s);
          const b = run(lang, input, [nfd(expected)], s);
          expect({ ...b, matched: nfc(b.matched) }).toEqual(a);
        }),
      );
    });

    it('reports differences only for dimensions the profile declares', () => {
      fc.assert(
        fc.property(phrase, phrase, strictness, (input, expected, s) => {
          for (const d of run(lang, input, [nfc(expected)], s).differences) {
            expect(dimIds.has(d.dimensionId)).toBe(true);
          }
        }),
      );
    });

    it('acceptedWithDifferences always has a non-empty differences list; correct has none', () => {
      fc.assert(
        fc.property(phrase, phrase, strictness, (input, expected, s) => {
          const r = run(lang, input, [nfc(expected)], s);
          if (r.outcome === 'acceptedWithDifferences')
            expect(r.differences.length).toBeGreaterThan(0);
          if (r.outcome === 'correct') {
            expect(r.differences).toEqual([]);
            expect(r.wordsWithDifferences).toEqual([]);
          }
        }),
      );
    });

    it('every word with a difference is listed in wordsWithDifferences', () => {
      fc.assert(
        fc.property(phrase, phrase, strictness, (input, expected, s) => {
          const r = run(lang, input, [nfc(expected)], s);
          for (const d of r.differences) expect(r.wordsWithDifferences).toContain(d.position.token);
        }),
      );
    });

    it('an answer identical to an accepted one is correct', () => {
      fc.assert(
        fc.property(phrase, strictness, (expected, s) => {
          expect(run(lang, expected, [nfc(expected)], s).outcome).toBe('correct');
        }),
      );
    });

    it('omitting every declared mark is never incorrect when all dimensions are lenient', () => {
      const lenient = Object.fromEntries([...dimIds].map((id) => [id, 'lenient' as const]));
      fc.assert(
        fc.property(phrase, (expected) => {
          const r = run(lang, stripDeclaredMarks(lang.profile, expected), [nfc(expected)], lenient);
          expect(r.outcome).not.toBe('incorrect');
        }),
      );
    });

    it('with every dimension strict, only an exact answer is accepted', () => {
      const strict = Object.fromEntries([...dimIds].map((id) => [id, 'strict' as const]));
      fc.assert(
        fc.property(phrase, phrase, (input, expected) => {
          const r = run(lang, input, [nfc(expected)], strict);
          expect(r.outcome).not.toBe('acceptedWithDifferences');
        }),
      );
    });

    it('matched is always one of the accepted answers', () => {
      fc.assert(
        fc.property(
          phrase,
          fc.array(phrase, { minLength: 1, maxLength: 3 }),
          strictness,
          (input, acc, s) => {
            const accepted = acc.map(nfc);
            expect(accepted).toContain(run(lang, input, accepted, s).matched);
          },
        ),
      );
    });
  });
}
