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

/** `draft.distractors`: plausible wrong options for a choice exercise. */
export const draftDistractorsOutputSchema = z.strictObject({
  distractors: z
    .array(z.strictObject({ text, whyWrong: z.string().min(1) }))
    .min(1)
    .max(10),
});

/** `draft.alternatives`: other correct renderings to accept for a sentence. */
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

/** By the name used in prompt frontmatter (`outputSchema`). */
export const AI_OUTPUT_SCHEMAS = {
  draftSentenceOutput: draftSentenceOutputSchema,
  draftDistractorsOutput: draftDistractorsOutputSchema,
  draftAlternativesOutput: draftAlternativesOutputSchema,
  checkToneDiacriticsOutput: checkToneDiacriticsOutputSchema,
} as const;
export type AiOutputSchemaName = keyof typeof AI_OUTPUT_SCHEMAS;
