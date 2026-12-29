// Output schemas for AI drafting and checking prompts (ai/prompts/*; contracts/ai-interface.md).
// A prompt's frontmatter names one of these as `outputSchema`; the `ai/` client validates every
// response against it and retries at most twice. Every target-language string must be NFC.
import { z } from 'zod';

/** Normalised to NFC on the way in: providers do not reliably emit NFC (Principle II). */
const text = z
  .string()
  .trim()
  .min(1)
  .transform((s) => s.normalize('NFC'));

/** `draft.sentence`: target-language sentences with their base-language meaning. */
export const draftSentenceOutputSchema = z.strictObject({
  sentences: z
    .array(z.strictObject({ text, meaning: text, notes: z.string().optional() }))
    .min(1)
    .max(20),
});

/** `draft.sentence` version 2 onward (T259; FR-090, FR-104): each sentence also names the learning
 * items it uses, from those it was offered. */
export const draftSentenceOutputV2Schema = z.strictObject({
  sentences: z
    .array(
      z.strictObject({
        text,
        meaning: text,
        learningItemIds: z.array(z.string().min(1)).min(1),
        notes: z.string().optional(),
      }),
    )
    .min(1)
    .max(20),
});

/** `draft.sentence` version 6 onward (2026-12-28): a sentence may be a two-line exchange, its second
 * speaker's line in `reply`. */
export const draftSentenceOutputV3Schema = z.strictObject({
  sentences: z
    .array(
      z.strictObject({
        text,
        meaning: text,
        reply: z.strictObject({ text, meaning: text }).nullish(),
        learningItemIds: z.array(z.string().min(1)).min(1),
        notes: z.string().nullish(),
      }),
    )
    .min(1)
    .max(20),
});

/** `draft.item` (T259; FR-090): for each target item of a plan unit, its form (unless the plan fixes
 * it), meaning and other accepted meanings. */
export const draftItemOutputSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        learningItemId: z.string().min(1),
        form: text.optional(),
        meaning: text,
        acceptedMeanings: z.array(text).max(10).default([]),
        notes: z.string().optional(),
      }),
    )
    .min(1)
    .max(40),
});

/** `draft.distractors` (retired with T259; kept for its locked prompt version): plausible wrong
 * options for a choice exercise. */
export const draftDistractorsOutputSchema = z.strictObject({
  distractors: z
    .array(z.strictObject({ text, whyWrong: z.string().min(1) }))
    .min(1)
    .max(10),
});

/** `draft.alternatives`: other correct answers to accept for a sentence or item, in one direction. */
export const draftAlternativesOutputSchema = z.strictObject({
  alternatives: z.array(text).max(20),
});

/** `check.toneDiacritics`: a second opinion on marks, per word. It never approves anything. */
export const checkToneDiacriticsOutputSchema = z.strictObject({
  verdict: z.enum(['ok', 'suspect']),
  words: z.array(
    z.strictObject({
      index: z.int().min(0),
      word: z.string().min(1),
      ok: z.boolean(),
      suggestion: text.optional(),
      reason: z.string().optional(),
    }),
  ),
});

/** What `check.toneDiacritics` looks at from prompt version 2 (2026-12-29). */
export const LANGUAGE_CHECK_ASPECTS = [
  'marks',
  'spelling',
  'naturalness',
  'respect',
  'meaning',
] as const;

/** `check.toneDiacritics` from prompt version 2: several entries in one call, each judged as a
 * whole, with its problems by aspect. A suspect entry must name at least one problem. */
export const checkToneDiacriticsOutputV2Schema = z.strictObject({
  items: z
    .array(
      z
        .strictObject({
          n: z.int().min(1),
          verdict: z.enum(['ok', 'suspect']),
          problems: z
            .array(
              z.strictObject({
                aspect: z.enum(LANGUAGE_CHECK_ASPECTS),
                word: z.string().nullish(),
                suggestion: z.string().nullish(),
                reason: z.string().min(1),
              }),
            )
            .max(20)
            .default([]),
        })
        .refine((i) => i.verdict === 'ok' || i.problems.length > 0, {
          message: 'a suspect entry names at least one problem',
        }),
    )
    .min(1)
    .max(40),
});

/** By the name used in prompt frontmatter (`outputSchema`). */
export const AI_OUTPUT_SCHEMAS = {
  draftSentenceOutput: draftSentenceOutputSchema,
  draftSentenceOutputV2: draftSentenceOutputV2Schema,
  draftSentenceOutputV3: draftSentenceOutputV3Schema,
  draftItemOutput: draftItemOutputSchema,
  draftDistractorsOutput: draftDistractorsOutputSchema,
  draftAlternativesOutput: draftAlternativesOutputSchema,
  checkToneDiacriticsOutput: checkToneDiacriticsOutputSchema,
  checkToneDiacriticsOutputV2: checkToneDiacriticsOutputV2Schema,
} as const;
export type AiOutputSchemaName = keyof typeof AI_OUTPUT_SCHEMAS;
