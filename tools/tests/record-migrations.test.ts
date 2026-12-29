// Record upgrades (2026-12-29; docs/dev/record-formats.md). Every record format ever stored is kept in
// fixtures/record-formats/, and must still be valid after the migrations: a schema change that
// would flag existing records fails here until it comes with one.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { contentItemSchema, learningItemSchema, sentenceSchema } from '@soro/content-schema';
import { describe, expect, it } from 'vitest';
import { migrateRecords, migrationLog, RECORD_MIGRATIONS } from '../src/lib/record-migrations.ts';
import { repoRoot } from './helpers/bundle.ts';

const fixtures = path.join(repoRoot, 'tools/tests/fixtures/record-formats');
const NOW = new Date('2026-12-29T12:00:00Z');

function copyOf(format: string) {
  const base = mkdtempSync(path.join(tmpdir(), 'soro-formats-'));
  const drafts = path.join(base, 'drafts');
  mkdirSync(drafts);
  cpSync(path.join(fixtures, format), path.join(drafts, 'zz-course'), { recursive: true });
  const run = () =>
    JSON.parse(readFileSync(path.join(drafts, 'zz-course/run.json'), 'utf8')) as {
      items: unknown[];
      learningItems?: unknown[];
      sentences?: unknown[];
    };
  return { drafts, run };
}

describe('record formats', () => {
  it.each(readdirSync(fixtures))(
    '%s: records stored then are valid after the upgrades',
    (format) => {
      const { drafts, run } = copyOf(format);
      migrateRecords({ drafts }, { now: NOW });
      const problems = [
        ...run().items.map((i) => contentItemSchema.safeParse(i)),
        ...(run().learningItems ?? []).map((i) => learningItemSchema.safeParse(i)),
        ...(run().sentences ?? []).map((i) => sentenceSchema.safeParse(i)),
      ].flatMap((r) =>
        r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`),
      );
      expect(problems).toEqual([]);
    },
  );

  it('an upgrade is recorded once, and a second run changes nothing', () => {
    const { drafts, run } = copyOf('2026-12-28-media-without-fingerprint');
    const before = JSON.stringify(run());
    const expected = [
      { id: '0001-media-fingerprint', file: 'drafts/zz-course/run.json', records: 1 },
    ];
    expect(migrateRecords({ drafts }, { now: NOW, dryRun: true })).toMatchObject(expected);
    expect(JSON.stringify(run())).toBe(before);
    expect(existsSync(migrationLog(drafts))).toBe(false);
    expect(migrateRecords({ drafts }, { now: NOW })).toMatchObject(expected);
    expect(migrateRecords({ drafts }, { now: NOW })).toEqual([]);
    expect(JSON.parse(readFileSync(migrationLog(drafts), 'utf8'))).toMatchObject(expected);
  });

  it('migrations are numbered in order', () => {
    const ids = RECORD_MIGRATIONS.map((m) => m.id);
    expect([...ids].sort()).toEqual(ids);
    expect(ids.every((id, i) => id.startsWith(String(i + 1).padStart(4, '0')))).toBe(true);
  });
});
