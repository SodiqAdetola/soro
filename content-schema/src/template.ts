// Exercise templates (data-model.md "Exercise templates"; FR-092; constitution Principle IV:
// templates are approved components). Template code lives in `engine/src/generate/` and holds no
// target- or base-language text. Which template versions are approved is data, in
// `content/templates/templates.json`; changing what a template produces means a new version.
import { z } from 'zod';
import { isoDateTimeSchema } from './common.ts';
import type { ExerciseType } from './exercise.ts';

export const TEMPLATE_IDS = [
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
export const templateIdSchema = z.enum(TEMPLATE_IDS);
export type TemplateId = z.infer<typeof templateIdSchema>;

/** The exercise type each template makes. */
export const TEMPLATE_EXERCISE_TYPES: Readonly<Record<TemplateId, ExerciseType>> = {
  translateToBase: 'typeTranslation',
  translateToTarget: 'typeTranslation',
  wordBankToBase: 'wordBankBuild',
  wordBankToTarget: 'wordBankBuild',
  listenAndType: 'typeWhatYouHear',
  speak: 'readAloud',
  matchPairs: 'matchPairs',
  chooseToBase: 'chooseTranslation',
  chooseToTarget: 'chooseTranslation',
};

export const templateApprovalSchema = z.strictObject({
  templateId: templateIdSchema,
  version: z.int().min(1),
  /** A pseudonymous ID. */
  approvedBy: z.string().min(1),
  approvedAt: isoDateTimeSchema,
});
export type TemplateApproval = z.infer<typeof templateApprovalSchema>;

export const templatesFileSchema = z.strictObject({
  templates: z.array(templateApprovalSchema).superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((t, i) => {
      const key = `${t.templateId}@${t.version}`;
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'duplicateTemplateVersion', path: [i] });
      }
      seen.add(key);
    });
  }),
});
export type TemplatesFile = z.infer<typeof templatesFileSchema>;

/** Whether this exact template version is approved. */
export const isTemplateApproved = (
  file: TemplatesFile,
  templateId: string,
  version: number,
): boolean => file.templates.some((t) => t.templateId === templateId && t.version === version);
