// Upgrading stored records when their format changes (added 2026-12-29; docs/dev/record-formats.md).
//
// The rule: a field is required only if something uses it, and a change that would make existing
// records invalid comes with a migration here that upgrades them. Records are never flagged for
// being old. A migration changes a record's shape, never its content, its approval or its history:
// what it adds must be derivable from what is already there.
//
// Migrations run, in order, over the courses and drafts folders before `soro content pull` reads
// them and by `soro content migrate`. Each leaves alone what is already upgraded, so they can run
// any number of times. Every change is recorded in record-migrations.json in the drafts folder, so `soro content save` keeps it.
// The backend's tables are upgraded by its own numbered SQL migrations.
//
// Adding one: append it (never edit or reorder those here), and add a record in the old format to
// tools/tests/fixtures/record-formats/. The test there fails for a schema change without one.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type FileKind = 'items' | 'learningItems' | 'sentences' | 'run';
type Raw = Record<string, unknown>;

export type RecordMigration = {
  /** `NNNN-what`, unique and in order. */
  id: string;
  what: string;
  /** Upgrades one file's parsed content in place; returns how many records it changed. */
  up: (kind: FileKind, data: unknown, dir: string) => number;
};

const contentItems = (kind: FileKind, data: unknown): Raw[] =>
  kind === 'items'
    ? (data as Raw[])
    : kind === 'run' && Array.isArray((data as Raw).items)
      ? ((data as Raw).items as Raw[])
      : [];

export const RECORD_MIGRATIONS: readonly RecordMigration[] = [
  {
    id: '0001-media-fingerprint',
    what: 'a clip or picture recorded without its file’s fingerprint and size gets them from the file',
    up(kind, data, dir) {
      let n = 0;
      for (const item of contentItems(kind, data)) {
        if (item.kind === 'text' || typeof item.mediaPath !== 'string') continue;
        if (item.sha256 !== undefined && item.bytes !== undefined) continue;
        const file = path.resolve(dir, item.mediaPath);
        if (!file.startsWith(dir + path.sep) || !existsSync(file)) continue;
        const bytes = readFileSync(file);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        // Half a record that disagrees with the file is a fault, not an old format.
        if ((item.sha256 ?? sha256) !== sha256 || (item.bytes ?? bytes.length) !== bytes.length) {
          continue;
        }
        Object.assign(item, { sha256, bytes: bytes.length });
        n++;
      }
      return n;
    },
  },
];

export type AppliedMigration = {
  id: string;
  what: string;
  at: string;
  file: string;
  records: number;
};

const KINDS: Record<string, FileKind> = {
  'items.json': 'items',
  'learning-items.json': 'learningItems',
  'sentences.json': 'sentences',
};

/** Every record file of the courses and drafts folders, with its kind. */
function recordFiles(roots: { courses?: string | undefined; drafts?: string | undefined }) {
  const out: { file: string; kind: FileKind }[] = [];
  const dirs = (root: string | undefined) =>
    root && existsSync(root)
      ? readdirSync(root, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => path.join(root, d.name))
      : [];
  for (const dir of dirs(roots.courses)) {
    for (const [f, kind] of Object.entries(KINDS)) {
      if (existsSync(path.join(dir, f))) out.push({ file: path.join(dir, f), kind });
    }
  }
  for (const dir of dirs(roots.drafts)) {
    for (const f of readdirSync(dir).sort()) {
      if (f.endsWith('.json')) out.push({ file: path.join(dir, f), kind: 'run' });
    }
  }
  return out;
}

export const migrationLog = (drafts: string) =>
  path.join(path.resolve(drafts), 'record-migrations.json');

/** Upgrades every record file. With `dryRun` it says what it would do and writes nothing. A file that
 * is not valid JSON is left alone (`soro doctor` reports it). */
export function migrateRecords(
  roots: { courses?: string | undefined; drafts?: string | undefined },
  opts: { now: Date; dryRun?: boolean; migrations?: readonly RecordMigration[] },
): AppliedMigration[] {
  const applied: AppliedMigration[] = [];
  const base = roots.drafts ?? roots.courses;
  if (!base) return applied;
  for (const { file, kind } of recordFiles(roots)) {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    let changed = false;
    for (const m of opts.migrations ?? RECORD_MIGRATIONS) {
      const records = m.up(kind, data, path.dirname(file));
      if (!records) continue;
      changed = true;
      applied.push({
        id: m.id,
        what: m.what,
        at: opts.now.toISOString(),
        file: path.relative(path.dirname(path.resolve(base)), file),
        records,
      });
    }
    if (changed && !opts.dryRun) writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  }
  if (applied.length && !opts.dryRun) {
    const log = migrationLog(base);
    const before = existsSync(log)
      ? (JSON.parse(readFileSync(log, 'utf8')) as AppliedMigration[])
      : [];
    writeFileSync(log, JSON.stringify([...before, ...applied], null, 2) + '\n');
  }
  return applied;
}
