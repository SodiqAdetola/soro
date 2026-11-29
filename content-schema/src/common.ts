// Shared primitives for the content schemas (data-model.md §1).
import { z } from 'zod';

/** A BCP 47 language tag (simplified: language subtag plus optional subtags). `zz-*` is reserved
 * for synthetic test languages (data-model.md `LanguageProfile.languageCode`). */
export const languageCodeSchema = z
  .string()
  .regex(/^(?:(?:[a-z]{2,3}|und)(?:-[A-Za-z0-9]{2,8})*|zz-[a-z0-9]+(?:-[a-z0-9]+)*)$/, {
    message: 'bcp47',
  });

export const semverSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/, { message: 'semver' });

/** An identifier used for courses, units, lessons, exercises and items. */
export const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, { message: 'id' });

/** A dimension identifier declared by a language profile. */
export const dimensionIdSchema = z
  .string()
  .regex(/^[a-z][A-Za-z0-9]*$/, { message: 'dimensionId' });

export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, { message: 'sha256' });

export const isNfc = (s: string): boolean => s === s.normalize('NFC');

/** A string that must already be in Unicode NFC (constitution Principle II). */
export const nfcStringSchema = z.string().refine(isNfc, { message: 'notNfc' });

export const strictnessLevelSchema = z.enum(['strict', 'lenient', 'ignore']);
export type StrictnessLevel = z.infer<typeof strictnessLevelSchema>;

/** Per-dimension strictness; keys are profile dimension IDs. */
export const strictnessMapSchema = z.record(dimensionIdSchema, strictnessLevelSchema);
export type StrictnessMap = z.infer<typeof strictnessMapSchema>;

/** Where speech checking runs (research A11). Shared by `speech.json` and `course-config.json`. */
export const speechSourceSchema = z.enum([
  'platform',
  'gatewayTranscribe',
  'gatewayVerify',
  'none',
]);
export type SpeechSourceKind = z.infer<typeof speechSourceSchema>;

/** `zz-*` codes are reserved for synthetic test languages (constitution Principle II). Their
 * bundles are never packed for production. */
export const isSyntheticLanguageCode = (code: string): boolean => /^zz-/.test(code);
