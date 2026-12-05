// T253: generation is deterministic and order-independent for any subset of templates and any
// order of the unordered inputs (SC-029), and every exercise is valid and approved-only.
import { exerciseItemRefs, exerciseSchema } from '@soro/content-schema';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generateExercises } from '../../src/generate/index.ts';
import { loadProfile } from '../../src/profile/index.ts';
import { ALL_TEMPLATES, generateInput, shuffled } from '../helpers/generate.ts';
import { cloneJson, enProfileJson, yoProfileJson } from '../helpers/profiles.ts';

const load = (json: unknown) => {
  const r = loadProfile(json);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const target = {
  profile: load(cloneJson(yoProfileJson)),
  words: ['zá', 'vò', 'ké', 'pì', 'fú', 'mà'],
  join: ' ',
};
const base = load(cloneJson(enProfileJson));

describe('generateExercises (property)', () => {
  it('same output for any order; valid, approved-only exercises', () => {
    fc.assert(
      fc.property(
        fc.subarray([...ALL_TEMPLATES], { minLength: 1 }),
        fc.boolean(),
        fc.nat(1000),
        (templates, audio, seed) => {
          const { args, texts, clips } = generateInput(target, base, {
            templates: templates.map((templateId) => ({ templateId, version: 1 })),
            audio,
          });
          const a = generateExercises(args);
          const b = generateExercises({
            ...args,
            templates: shuffled(args.templates, seed),
            pool: shuffled(args.pool, seed + 1),
            texts: Object.fromEntries(shuffled(Object.entries(args.texts), seed + 2)),
          });
          expect(JSON.stringify(b)).toBe(JSON.stringify(a));
          if (!a.ok) return;
          const known = new Set([...Object.keys(texts), ...Object.values(clips)]);
          for (const e of a.value) {
            expect(exerciseSchema.safeParse(e).success).toBe(true);
            for (const ref of exerciseItemRefs(e)) expect(known.has(ref)).toBe(true);
            if (!audio) expect(e.modality).not.toBe('listening');
          }
        },
      ),
      { numRuns: 40, seed: 20261204 },
    );
  });
});
