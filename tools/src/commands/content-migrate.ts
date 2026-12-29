// `soro content migrate` (added 2026-12-29; docs/dev/record-formats.md): upgrades stored records to
// the current format (lib/record-migrations.ts). `soro content pull` does this first by itself.
import { failed, type Command } from '../lib/command.ts';
import { coursesRoot, draftsRoot } from '../lib/paths.ts';
import { migrateRecords } from '../lib/record-migrations.ts';

export const contentMigrateCommand: Command = {
  name: 'content migrate',
  summary:
    'Upgrade stored course and draft records to the current format, and record what changed.',
  usage: 'soro content migrate [--dry-run] [--courses <dir>] [--drafts <dir>]',
  options: {
    'dry-run': { type: 'boolean' },
    courses: { type: 'string' },
    drafts: { type: 'string' },
  },
  async run(values, ctx) {
    const drafts = draftsRoot(values, ctx);
    if (!drafts.ok) return failed(drafts.code, drafts.message);
    const applied = migrateRecords(
      { courses: coursesRoot(values, ctx), drafts: drafts.dir },
      { now: new Date(), dryRun: values['dry-run'] === true },
    );
    return { ok: true, data: { applied }, errors: [], warnings: [] };
  },
};
