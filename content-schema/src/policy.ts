// RegionalAgePolicy (data-model.md "RegionalAgePolicy"; FR-044).
//
// Adding a market is a data change to `content/policy/regional-age-policy.json`. A country not
// listed is never admitted: `default.admit` can only be false.
import { z } from 'zod';
import { semverSchema } from './common.ts';

/** ISO 3166-1 alpha-2, upper case. */
export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/, { message: 'iso3166' });

export const regionalAgePolicySchema = z.strictObject({
  version: semverSchema,
  countries: z.record(countryCodeSchema, z.strictObject({ minAge: z.int().min(13) })),
  default: z.strictObject({ admit: z.literal(false) }),
});

export type RegionalAgePolicy = z.infer<typeof regionalAgePolicySchema>;
