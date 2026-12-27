// T087: the committed regional age policy validates against the T018 schema, and admits only the
// launch markets (UK, US and Canada) at 13 (data-model.md RegionalAgePolicy; FR-044).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { regionalAgePolicySchema } from '../src/policy.ts';

const file = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../content/policy/regional-age-policy.json',
);

describe('content/policy/regional-age-policy.json', () => {
  it('is valid, versioned, and admits GB, US and CA at 13, and nowhere else', () => {
    const policy = regionalAgePolicySchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    expect(policy.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(policy.countries).toEqual({
      CA: { minAge: 13 },
      GB: { minAge: 13 },
      US: { minAge: 13 },
    });
    expect(policy.default).toEqual({ admit: false });
  });
});
