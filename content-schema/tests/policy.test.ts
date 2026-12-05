// T018: RegionalAgePolicy schema.
import { describe, expect, it } from 'vitest';
import { regionalAgePolicySchema } from '../src/policy.ts';

const valid = () => ({
  version: '1.0.0',
  countries: { GB: { minAge: 13 }, US: { minAge: 13 }, CA: { minAge: 13 } },
  default: { admit: false },
});

describe('regionalAgePolicySchema', () => {
  it('accepts the launch policy shape', () => {
    expect(regionalAgePolicySchema.safeParse(valid()).success).toBe(true);
  });
  it('never admits unlisted countries by default', () => {
    expect(
      regionalAgePolicySchema.safeParse({ ...valid(), default: { admit: true } }).success,
    ).toBe(false);
  });
  it('rejects a minimum age below 13', () => {
    expect(
      regionalAgePolicySchema.safeParse({ ...valid(), countries: { GB: { minAge: 12 } } }).success,
    ).toBe(false);
  });
  it('rejects country codes that are not ISO 3166-1 alpha-2', () => {
    expect(
      regionalAgePolicySchema.safeParse({ ...valid(), countries: { gb: { minAge: 13 } } }).success,
    ).toBe(false);
    expect(
      regionalAgePolicySchema.safeParse({ ...valid(), countries: { GBR: { minAge: 13 } } }).success,
    ).toBe(false);
  });
  it('requires a version', () => {
    const { version: _v, ...rest } = valid();
    expect(regionalAgePolicySchema.safeParse(rest).success).toBe(false);
  });
});
