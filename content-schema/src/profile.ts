// LanguageProfile schema (data-model.md "LanguageProfile"; constitution Principles I and II).
//
// Everything language-specific lives in a profile. The engine reads only these fields and never
// checks a language code.
import { z } from 'zod';
import {
  dimensionIdSchema,
  isNfc,
  languageCodeSchema,
  nfcStringSchema,
  semverSchema,
} from './common.ts';

/** One Unicode combining mark (General_Category M), e.g. U+0301. */
const combiningMarkSchema = z.string().regex(/^\p{M}$/u, { message: 'combiningMark' });

/** A single base letter or cluster, in NFC, with no whitespace. */
const letterSchema = z
  .string()
  .min(1)
  .regex(/^\S+$/u, { message: 'letter' })
  .refine(isNfc, { message: 'notNfc' });

export const dimensionKindSchema = z.enum(['tone', 'letter', 'length', 'custom']);

export const dimensionMarksSchema = z.strictObject({
  /** Combining codepoints that express this dimension. */
  combining: z.array(combiningMarkSchema).min(1),
  /** Base letters the marks attach to; omitted means any letter. */
  baseLetters: z.array(letterSchema).min(1).optional(),
  /** The value an unmarked syllable has, e.g. "mid" (FR-017 note). */
  unmarkedValue: z.string().min(1).optional(),
  /** Interface locale keys naming the value each mark expresses, e.g. U+0301 →
   * "dimensionValue.tone.high", so feedback can say "missing high tone" (FR-030). Optional. */
  valueLabelKeys: z.record(combiningMarkSchema, z.string().min(1)).optional(),
  /** Locale key naming the unmarked value, e.g. "dimensionValue.tone.mid". Needs unmarkedValue. */
  unmarkedLabelKey: z.string().min(1).optional(),
});

export const toneBearingSchema = z.strictObject({
  vowels: z.array(letterSchema).min(1),
  syllabicNasals: z.array(letterSchema),
});

export const dimensionSchema = z.strictObject({
  id: dimensionIdSchema,
  /** Locale key for the dimension's name in feedback (Principle V). */
  labelKey: z.string().min(1),
  kind: dimensionKindSchema,
  marks: dimensionMarksSchema,
  toneBearing: toneBearingSchema.optional(),
});

export const segmentationSchema = z.enum(['space', 'none', 'custom']);

/** A generic, data-driven segmenter for `segmentation: "custom"`. It names a strategy, never a
 * language (data-model.md `LanguageProfile.segmentation`). */
export const segmenterSchema = z.discriminatedUnion('strategy', [
  z.strictObject({
    strategy: z.literal('separators'),
    /** Characters that separate words, e.g. a script's own word divider. */
    separators: z.array(z.string().regex(/^.$/su, { message: 'singleChar' })).min(1),
  }),
]);

export const inputEquivalenceSchema = z.strictObject({
  typed: nfcStringSchema.min(1),
  canonical: nfcStringSchema.min(1),
  dimension: dimensionIdSchema,
});

export const profileSpeechSchema = z.strictObject({
  stripDimensions: z.array(dimensionIdSchema),
  maxWordEditRatio: z.number().min(0).max(1),
  defaultAcceptThreshold: z.number().min(0).max(1),
});

/** Groups of interchangeable spellings of one word, as data (decided 2026-11-28; T191): for a base
 * language, for example British and American spellings. Each word is a single word in NFC. */
export const spellingVariantsSchema = z.array(
  z.array(nfcStringSchema.regex(/^\S+$/u, { message: 'singleWord' })).min(2),
);

/** A small edit-distance allowance for typed answers, applied only when the profile grades a
 * base-language answer, never a target-language one (T192; constitution Principle III). */
export const typoToleranceSchema = z.strictObject({
  /** Letter edits allowed in one word. */
  maxEdits: z.int().min(1),
  /** Only words at least this many letters long get the allowance. */
  minWordLength: z.int().min(1),
});

/** One of the language's characters' names (decided 2026-12-27; proper-names.ts): shown in a
 * plain `display` form, spoken from its fully marked `spoken` form, which differs from it only in
 * the profile's dimension marks. `voiceKey` is the voice character (tts.json) who has this name. */
export const properNameSchema = z.strictObject({
  display: nfcStringSchema.regex(/^\S+$/u, { message: 'singleWord' }),
  spoken: nfcStringSchema.regex(/^\S+$/u, { message: 'singleWord' }),
  voiceKey: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/)
    .optional(),
});

export const languageProfileSchema = z
  .strictObject({
    languageCode: languageCodeSchema,
    version: semverSchema,
    /** ISO 15924 script code, e.g. "Latn". */
    script: z.string().regex(/^[A-Z][a-z]{3}$/, { message: 'iso15924' }),
    direction: z.enum(['ltr', 'rtl']),
    segmentation: segmentationSchema,
    segmenter: segmenterSchema.optional(),
    dimensions: z.array(dimensionSchema),
    inputEquivalences: z.array(inputEquivalenceSchema),
    speech: profileSpeechSchema,
    reviewBaseline: z.string().min(1),
    screenReaderLang: languageCodeSchema,
    spellingVariants: spellingVariantsSchema.optional(),
    typoTolerance: typoToleranceSchema.optional(),
    /** The characters' names: the only personal names content may use (proper-names.ts). */
    properNames: z.array(properNameSchema).optional(),
  })
  .superRefine((p, ctx) => {
    const ids = new Set<string>();
    p.dimensions.forEach((d, i) => {
      if (ids.has(d.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'duplicateDimension',
          path: ['dimensions', i, 'id'],
        });
      }
      ids.add(d.id);
    });

    const marks = new Map<string, string>();
    p.dimensions.forEach((d, i) => {
      d.marks.combining.forEach((m, j) => {
        if (marks.has(m) && marks.get(m) !== d.id) {
          ctx.addIssue({
            code: 'custom',
            message: 'markInTwoDimensions',
            path: ['dimensions', i, 'marks', 'combining', j],
          });
        }
        marks.set(m, d.id);
      });
    });

    p.dimensions.forEach((d, i) => {
      for (const mark of Object.keys(d.marks.valueLabelKeys ?? {})) {
        if (!d.marks.combining.includes(mark)) {
          ctx.addIssue({
            code: 'custom',
            message: 'valueLabelForUndeclaredMark',
            path: ['dimensions', i, 'marks', 'valueLabelKeys', mark],
          });
        }
      }
      if (d.marks.unmarkedLabelKey && !d.marks.unmarkedValue) {
        ctx.addIssue({
          code: 'custom',
          message: 'unmarkedLabelWithoutValue',
          path: ['dimensions', i, 'marks', 'unmarkedLabelKey'],
        });
      }
    });

    p.inputEquivalences.forEach((e, i) => {
      if (!ids.has(e.dimension)) {
        ctx.addIssue({
          code: 'custom',
          message: 'unknownDimension',
          path: ['inputEquivalences', i, 'dimension'],
        });
      }
    });
    p.speech.stripDimensions.forEach((d, i) => {
      if (!ids.has(d)) {
        ctx.addIssue({
          code: 'custom',
          message: 'unknownDimension',
          path: ['speech', 'stripDimensions', i],
        });
      }
    });

    const variantWords = new Set<string>();
    (p.spellingVariants ?? []).forEach((group, i) => {
      group.forEach((word, j) => {
        const key = word.toLowerCase();
        if (variantWords.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: 'duplicateVariant',
            path: ['spellingVariants', i, j],
          });
        }
        variantWords.add(key);
      });
    });

    // A name's display form has no dimension mark, and its spoken form differs only in marks.
    const declared = new Set(p.dimensions.flatMap((d) => d.marks.combining));
    const bare = (w: string) =>
      [...w.normalize('NFD')]
        .filter((c) => !declared.has(c))
        .join('')
        .normalize('NFC');
    const shown = new Set<string>();
    (p.properNames ?? []).forEach((n, i) => {
      if ([...n.display.normalize('NFD')].some((c) => declared.has(c))) {
        ctx.addIssue({
          code: 'custom',
          message: 'nameDisplayMarked',
          path: ['properNames', i, 'display'],
        });
      }
      if (bare(n.spoken) !== n.display) {
        ctx.addIssue({
          code: 'custom',
          message: 'nameSpokenDiffers',
          path: ['properNames', i, 'spoken'],
        });
      }
      if (shown.has(n.display.toLowerCase())) {
        ctx.addIssue({
          code: 'custom',
          message: 'duplicateName',
          path: ['properNames', i, 'display'],
        });
      }
      shown.add(n.display.toLowerCase());
    });

    if (p.segmentation === 'custom' && !p.segmenter) {
      ctx.addIssue({ code: 'custom', message: 'segmenterRequired', path: ['segmenter'] });
    }
    if (p.segmentation !== 'custom' && p.segmenter) {
      ctx.addIssue({ code: 'custom', message: 'segmenterNotAllowed', path: ['segmenter'] });
    }
  });

export type LanguageProfile = z.infer<typeof languageProfileSchema>;
export type Dimension = z.infer<typeof dimensionSchema>;
export type DimensionKind = z.infer<typeof dimensionKindSchema>;
export type InputEquivalence = z.infer<typeof inputEquivalenceSchema>;
export type Segmentation = z.infer<typeof segmentationSchema>;
