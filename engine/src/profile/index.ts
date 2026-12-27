// Language profile loading (contracts/engine-api.md "Profiles"; constitution Principles I, II).
//
// The profile is validated with the shared content-schema. The engine never inspects the
// language code: everything it does is driven by the profile's fields.
import { languageProfileSchema, type LanguageProfile } from '@soro/content-schema';
import type { Result } from '../result.ts';

export type { LanguageProfile };

/** One problem with a profile. `code` is a stable machine-readable code (a content-schema
 * refinement code such as `unknownDimension`, or a zod issue code such as `invalid_type`). */
export type ProfileError = { path: (string | number)[]; code: string };

/** Validates `json` as a LanguageProfile. On success the profile is deeply frozen. */
export function loadProfile(json: unknown): Result<LanguageProfile, ProfileError[]> {
  const parsed = languageProfileSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((issue) => ({
        path: issue.path.map((p) => (typeof p === 'symbol' ? String(p) : p)),
        code:
          issue.code === 'custom' || issue.code === 'invalid_format' ? issue.message : issue.code,
      })),
    };
  }
  return { ok: true, value: deepFreeze(parsed.data) };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
