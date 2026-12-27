// Exercise schema (data-model.md "Exercise"; FR-006 to FR-008, FR-017, FR-019, FR-032).
import { z } from 'zod';
import { idSchema, nfcStringSchema, strictnessMapSchema } from './common.ts';
import { templateIdSchema } from './template.ts';

export const READ_WRITE_TYPES = [
  'wordBankBuild',
  'typeTranslation',
  'typeMissingWord',
  'selectMissingWord',
  'chooseTranslation',
  'matchPicture',
  'matchPairs',
] as const;
export const LISTENING_TYPES = [
  'typeWhatYouHear',
  'chooseWhatYouHear',
  'buildWhatYouHear',
] as const;
export const SPEAKING_TYPES = [
  'listenRepeat',
  'readAloud',
  'speakTranslation',
  'dialogueRespond',
] as const;

/** Speaking types that need the learner to hear audio first (FR-032). */
export const AUDIO_DEPENDENT_SPEAKING_TYPES = ['listenRepeat', 'dialogueRespond'] as const;

/** Typed exercise types: every mark dimension is `ignore`, and `strictness` is refused (FR-017;
 * constitution v3.0.0 Principle III, 2026-12-04). */
export const TYPED_TYPES = ['typeTranslation', 'typeMissingWord', 'typeWhatYouHear'] as const;

export const exerciseTypeSchema = z.enum([
  ...READ_WRITE_TYPES,
  ...LISTENING_TYPES,
  ...SPEAKING_TYPES,
]);
export type ExerciseType = z.infer<typeof exerciseTypeSchema>;

export const modalitySchema = z.enum(['readWrite', 'listening', 'speaking']);
export type Modality = z.infer<typeof modalitySchema>;

export function modalityOf(type: ExerciseType): Modality {
  if ((LISTENING_TYPES as readonly string[]).includes(type)) return 'listening';
  if ((SPEAKING_TYPES as readonly string[]).includes(type)) return 'speaking';
  return 'readWrite';
}

export const isAudioDependent = (type: ExerciseType): boolean =>
  modalityOf(type) === 'listening' ||
  (AUDIO_DEPENDENT_SPEAKING_TYPES as readonly string[]).includes(type);

export const acceptedAnswerSchema = z.strictObject({
  text: nfcStringSchema.min(1),
  itemId: idSchema,
});

export const accessibleAlternativeSchema = z.strictObject({
  kind: z.enum(['text', 'skip']),
  itemId: idSchema.optional(),
});

/** The longest exercise ID a generated exercise may have (data-model.md `Exercise.generated`). */
export const GENERATED_ID_MAX = 128;

/** Whether `exerciseId` is `<lessonId>.<templateId>.<16 lower-case hex digits>`, within 128
 * characters (data-model.md `Exercise.generated`; FR-092). */
export const isGeneratedExerciseId = (
  exerciseId: string,
  lessonId: string,
  templateId: string,
): boolean =>
  exerciseId.length <= GENERATED_ID_MAX &&
  lessonId.length > 0 &&
  exerciseId.startsWith(`${lessonId}.${templateId}.`) &&
  /^[0-9a-f]{16}$/.test(exerciseId.slice(lessonId.length + templateId.length + 2));

/** Present on every generated exercise (FR-092); hand-made exercises have none. */
export const generatedSchema = z.strictObject({
  templateId: templateIdSchema,
  templateVersion: z.int().min(1),
  sentenceId: idSchema.optional(),
  learningItemIds: z.array(idSchema).min(1),
});

export const exerciseSchema = z
  .strictObject({
    exerciseId: idSchema,
    type: exerciseTypeSchema,
    direction: z.enum(['targetToBase', 'baseToTarget']).optional(),
    modality: modalitySchema,
    promptItemIds: z.array(idSchema),
    optionItemIds: z.array(idSchema).default([]),
    /** At least one; all approved content (FR-019). */
    accepted: z.array(acceptedAnswerSchema).min(1),
    strictness: strictnessMapSchema.optional(),
    accessibleAlternative: accessibleAlternativeSchema.optional(),
    speech: z.strictObject({ acceptThreshold: z.number().min(0).max(1).optional() }).optional(),
    replacementExerciseId: idSchema.optional(),
    /** The learning items this exercise practises (FR-070). */
    practises: z.array(idSchema).default([]),
    /** A subset of `practises`: items this exercise teaches; the runner marks them new (FR-071). */
    introduces: z.array(idSchema).default([]),
    /** The union of every item this exercise references, including the meaning of every item it
     * introduces; used for withdrawals (FR-013). */
    dependsOnItemIds: z.array(idSchema),
    generated: generatedSchema.optional(),
  })
  .superRefine((e, ctx) => {
    if (e.generated) {
      // The lesson ID is the part before `.<templateId>.`; it is checked against the lesson by
      // the generator and the pack builder.
      const marker = `.${e.generated.templateId}.`;
      const at = e.exerciseId.lastIndexOf(marker);
      if (
        at <= 0 ||
        !isGeneratedExerciseId(e.exerciseId, e.exerciseId.slice(0, at), e.generated.templateId)
      ) {
        ctx.addIssue({ code: 'custom', message: 'generatedId', path: ['exerciseId'] });
      }
    }
    // Typed answers never require marks, and authors cannot override that (constitution v3.0.0
    // Principle III; FR-017, 2026-12-04).
    if (e.strictness && (TYPED_TYPES as readonly string[]).includes(e.type)) {
      ctx.addIssue({ code: 'custom', message: 'typedStrictness', path: ['strictness'] });
    }
    const modality = modalityOf(e.type);
    if (e.modality !== modality) {
      ctx.addIssue({ code: 'custom', message: 'modalityMismatch', path: ['modality'] });
    }
    if (modality === 'listening' && !e.accessibleAlternative) {
      ctx.addIssue({
        code: 'custom',
        message: 'accessibleAlternativeRequired',
        path: ['accessibleAlternative'],
      });
    }
    if (e.accessibleAlternative?.kind === 'text' && !e.accessibleAlternative.itemId) {
      ctx.addIssue({
        code: 'custom',
        message: 'alternativeItemRequired',
        path: ['accessibleAlternative', 'itemId'],
      });
    }
    if (modality !== 'speaking' && e.speech) {
      ctx.addIssue({ code: 'custom', message: 'speechOnlyForSpeaking', path: ['speech'] });
    }
    if (modality !== 'speaking' && e.replacementExerciseId) {
      ctx.addIssue({
        code: 'custom',
        message: 'replacementOnlyForSpeaking',
        path: ['replacementExerciseId'],
      });
    }
    if (
      (AUDIO_DEPENDENT_SPEAKING_TYPES as readonly string[]).includes(e.type) &&
      !e.replacementExerciseId
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'replacementRequired',
        path: ['replacementExerciseId'],
      });
    }
    if (e.replacementExerciseId === e.exerciseId) {
      ctx.addIssue({
        code: 'custom',
        message: 'replacementIsSelf',
        path: ['replacementExerciseId'],
      });
    }
    if (new Set(e.practises).size !== e.practises.length) {
      ctx.addIssue({ code: 'custom', message: 'duplicatePractises', path: ['practises'] });
    }
    if (e.introduces.some((id) => !e.practises.includes(id))) {
      ctx.addIssue({ code: 'custom', message: 'introducesNotPractised', path: ['introduces'] });
    }
    const declared = new Set(e.dependsOnItemIds);
    for (const ref of exerciseItemRefs(e)) {
      if (!declared.has(ref)) {
        ctx.addIssue({
          code: 'custom',
          message: 'dependsOnItemIdsIncomplete',
          path: ['dependsOnItemIds'],
          params: { missing: ref },
        });
      }
    }
  });

export type Exercise = z.infer<typeof exerciseSchema>;

/** Every item an exercise references directly. `dependsOnItemIds` must include all of them. */
export function exerciseItemRefs(e: {
  promptItemIds: readonly string[];
  optionItemIds?: readonly string[] | undefined;
  accepted: readonly { itemId: string }[];
  accessibleAlternative?: { itemId?: string | undefined } | undefined;
}): string[] {
  const refs = new Set<string>([
    ...e.promptItemIds,
    ...(e.optionItemIds ?? []),
    ...e.accepted.map((a) => a.itemId),
  ]);
  if (e.accessibleAlternative?.itemId) refs.add(e.accessibleAlternative.itemId);
  return [...refs];
}

/** Exercise demand (data-model.md "Exercise demand"; FR-004, FR-071). Recognition types choose,
 * select or match; every other type (type, build, speak) is recall or production. Defined once
 * here and used by the stage-mix warning and the teach-before-test check. */
export const RECOGNITION_TYPES = [
  'chooseTranslation',
  'selectMissingWord',
  'matchPicture',
  'matchPairs',
  'chooseWhatYouHear',
] as const;

export type Demand = 'recognition' | 'recall';

export const demandOf = (type: ExerciseType): Demand =>
  (RECOGNITION_TYPES as readonly string[]).includes(type) ? 'recognition' : 'recall';

/** The most characters a typed answer may have (FR-098): the answer field, the report and the
 * database all count the same way. */
export const MAX_ANSWER_LENGTH = 200;

/** A typed answer's length: Unicode code points after NFC (FR-098), so a stacked-mark letter with no
 * single precomposed form, such as ẹ́, counts as more than one. */
export const answerLength = (s: string): number => [...s.normalize('NFC')].length;

/** Whether a typed answer fits the field (at most MAX_ANSWER_LENGTH characters; FR-098). */
export const fitsAnswer = (s: string): boolean => answerLength(s) <= MAX_ANSWER_LENGTH;
