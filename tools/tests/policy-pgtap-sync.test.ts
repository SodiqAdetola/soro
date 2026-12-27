// The approval policies embedded in backend/tests/pgtap/review-policy-e2e.test.sql (between its
// BEGIN/END BUNDLE POLICIES markers) are the bundles' own: if a bundle's approval-policy.json or
// policy-changelog.json changes, this fails until the test's copy is updated, so the end-to-end
// approval test always publishes the policy the console's decisions are made under.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = path.resolve(__dirname, '../..');
const sql = readFileSync(path.join(repo, 'backend/tests/pgtap/review-policy-e2e.test.sql'), 'utf8');
const block = sql.split('-- BEGIN BUNDLE POLICIES')[1]!.split('-- END BUNDLE POLICIES')[0]!;
const embedded = Object.fromEntries(
  [...block.matchAll(/function pg_temp\.(\w+)\(\).*?select '(.*)'::jsonb/g)].map((m) => [
    m[1]!,
    JSON.parse(m[2]!) as unknown,
  ]),
);
const bundle = (lang: string, file: string) =>
  JSON.parse(readFileSync(path.join(repo, 'content/languages', lang, `${file}.json`), 'utf8'));

describe('the end-to-end approval test publishes the bundles’ policies', () => {
  for (const lang of ['yo', 'en']) {
    it(`${lang}: approval-policy.json and its change log`, () => {
      expect(embedded[`${lang}_policy`]).toEqual(bundle(lang, 'approval-policy'));
      expect(embedded[`${lang}_changes`]).toEqual(bundle(lang, 'policy-changelog'));
    });
  }
});
