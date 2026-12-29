# Record formats

How the shape of stored content records may change (decided by the maintainer, 2026-12-29).

## The rule

1. **A field is required only if something uses it.** If no code reads it, it is optional, or not
   there at all.
2. **When a format changes, existing records are upgraded automatically.** They are never flagged for
   being old, and never sent back to a reviewer because of it.
3. **An upgrade is recorded**, and changes only a record's shape: never its content, its approval or
   its history. What it adds must follow from what is already there.
4. **A record that is still unsound after the upgrades is a fault of the system** (an integrity check,
   `checkKindOf` in `content-schema/src/approval-policy.ts`). It is held back and reported by
   `soro faults list` and `soro doctor`. It is never a review decision and never counts in agreement
   figures.

## Where upgrades live

| Records                                 | Upgraded by                                                                                       | Recorded in                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Course and draft files (`soro-content`) | `tools/src/lib/record-migrations.ts`, before every `soro content pull`, or `soro content migrate` | `drafts/record-migrations.json` in `soro-content` |
| Backend tables                          | a numbered SQL file in `backend/supabase/migrations/`                                             | the backend's own migration list                  |

`soro content migrate --dry-run` shows what an upgrade would change and writes nothing.

## Changing a format

1. Make the schema change.
2. Append a migration to `RECORD_MIGRATIONS`, or a new SQL migration, or both. Never edit or reorder
   one that has run.
3. Add a record in the old format under `tools/tests/fixtures/record-formats/<date>-<what>/`.
   `record-migrations.test.ts` checks that every format ever stored is valid after the upgrades, so
   a schema change that would flag existing records fails there first.
4. Run `node scripts/doctor-on-copy.mjs --email <you>`: `soro doctor` on a copy of the real data (see
   `CLAUDE.md`).
