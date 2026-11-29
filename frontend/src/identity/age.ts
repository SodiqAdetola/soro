// The age screen's rules (T088; FR-044; research A10; data-model.md `age_screen` and
// RegionalAgePolicy). The minimum age per country is data (content/policy/
// regional-age-policy.json), validated against the content-schema at load. The date of birth
// is only ever an argument here: nothing in this module stores it. The device computes the band,
// and only the result (admitted, band, policy version, country) is saved. A blocked result is
// kept on the device and never sent to Soro.
import { regionalAgePolicySchema, type RegionalAgePolicy } from '@soro/content-schema';
import { getLocales } from 'expo-localization';
import policyFile from '../../../content/policy/regional-age-policy.json';
import type { Db } from '../db/index.ts';

export const AGE_POLICY: RegionalAgePolicy = regionalAgePolicySchema.parse(policyFile);

export type AgeBand = '13-17' | 'adult';
export type AgeResult = {
  admitted: boolean;
  band: AgeBand | null;
  policyVersion: string;
  country: string | null;
};
export type Dob = { year: number; month: number; day: number };

/** Parses the three fields of the form. 'invalid' for anything that is not a real date. */
export function parseDob(fields: { day: string; month: string; year: string }): Dob | 'invalid' {
  const num = (s: string, digits: RegExp) => (digits.test(s.trim()) ? Number(s.trim()) : NaN);
  const day = num(fields.day, /^\d{1,2}$/);
  const month = num(fields.month, /^\d{1,2}$/);
  const year = num(fields.year, /^\d{4}$/);
  if (![day, month, year].every(Number.isInteger)) return 'invalid';
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return 'invalid';
  }
  return { year, month, day };
}

/** Whole years from `dob` to `today` (local calendar date). */
export function ageOn(dob: Dob, today: Date): number {
  const y = today.getFullYear();
  const m = today.getMonth() + 1;
  const d = today.getDate();
  return y - dob.year - (m < dob.month || (m === dob.month && d < dob.day) ? 1 : 0);
}

/** False when the date is in the future or implausibly far in the past. */
export function isPlausible(dob: Dob, today: Date): boolean {
  const age = ageOn(dob, today);
  return age >= 0 && age <= 120;
}

export function evaluateAge(
  dob: Dob,
  today: Date,
  country: string | null,
  policy: RegionalAgePolicy = AGE_POLICY,
): AgeResult {
  const rule = country ? policy.countries[country] : undefined;
  const age = ageOn(dob, today);
  if (!rule || age < rule.minAge) {
    return { admitted: false, band: null, policyVersion: policy.version, country };
  }
  return {
    admitted: true,
    band: age < 18 ? '13-17' : 'adult',
    policyVersion: policy.version,
    country,
  };
}

/** The device's region at first launch (research A10). Null when the device has none. */
export function deviceCountry(): string | null {
  const region = getLocales()[0]?.regionCode;
  return region && /^[A-Za-z]{2}$/.test(region) ? region.toUpperCase() : null;
}

export async function saveAgeResult(db: Db, r: AgeResult, now: Date = new Date()): Promise<void> {
  await db.runAsync(
    'INSERT INTO age_screen (id, admitted, band, policy_version, country, at) VALUES (1, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (id) DO UPDATE SET admitted = excluded.admitted, band = excluded.band, ' +
      'policy_version = excluded.policy_version, country = excluded.country, at = excluded.at',
    r.admitted ? 1 : 0,
    r.band,
    r.policyVersion,
    r.country,
    now.toISOString(),
  );
}

export async function loadAgeResult(db: Db): Promise<AgeResult | null> {
  const row = await db.getFirstAsync<{
    admitted: number;
    band: AgeBand | null;
    policy_version: string;
    country: string | null;
  }>('SELECT admitted, band, policy_version, country FROM age_screen WHERE id = 1');
  return row
    ? {
        admitted: row.admitted === 1,
        band: row.band,
        policyVersion: row.policy_version,
        country: row.country,
      }
    : null;
}
