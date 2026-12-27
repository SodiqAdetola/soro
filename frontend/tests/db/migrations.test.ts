// T046: device database migrations (data-model.md §3).
import { MIGRATIONS, MigrationError, migrate } from '../../src/db/index.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';

const TABLES = [
  'identity',
  'age_screen',
  'completions',
  'unlocks',
  'attempts',
  'settings',
  'sync_outbox',
  'event_outbox',
  'packs',
  'withdrawn_items',
  'content_cursor',
  'item_outcomes',
  'tips_seen',
  'sync_state',
  'pending_pack_updates',
  'fetched_outlines',
  'invitation_state',
  'wipe_guard',
  // 005_review (T296, T280, T285).
  'pack_deletions',
  'report_outbox',
  'milestones_seen',
];

async function columns(db: ReturnType<typeof memoryDb>, table: string) {
  return (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
}

describe('migrate', () => {
  it('creates every device table and records the version', async () => {
    const db = memoryDb();
    expect(await migrate(db)).toEqual({ from: 0, to: MIGRATIONS.length });
    const tables = (
      await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    ).map((t) => t.name);
    expect(tables.sort()).toEqual([...TABLES].sort());
    expect(
      (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version,
    ).toBe(MIGRATIONS.length);
  });

  it('has the data-model columns', async () => {
    const db = memoryDb();
    await migrate(db);
    expect(await columns(db, 'identity')).toEqual([
      'id',
      'identity_id',
      'is_anonymous',
      'age_band',
      'reinstall_safe',
      'device_id',
      'email',
    ]);
    expect(await columns(db, 'age_screen')).toEqual([
      'id',
      'admitted',
      'band',
      'policy_version',
      'country',
      'at',
    ]);
    expect(await columns(db, 'attempts')).toEqual(['lesson_id', 'state', 'hlc']);
    expect(await columns(db, 'settings')).toEqual(['key', 'value', 'hlc']);
    expect(await columns(db, 'sync_outbox')).toEqual(['op_id', 'op', 'created_hlc', 'sent_at']);
    expect(await columns(db, 'event_outbox')).toEqual(['id', 'name', 'props', 'client_at']);
    expect(await columns(db, 'packs')).toEqual([
      'pack_id',
      'pack_version',
      'path',
      'bytes',
      'installed_at',
    ]);
    expect(await columns(db, 'withdrawn_items')).toEqual(['item_id', 'revision']);
    expect(await columns(db, 'content_cursor')).toEqual(['id', 'last_revision']);
    expect(await columns(db, 'item_outcomes')).toEqual([
      'outcome_id',
      'attempt_id',
      'course_id',
      'lesson_id',
      'exercise_id',
      'learning_item_id',
      'outcome',
      'dimension_ids',
      'input_kind',
      'hlc',
      'synced',
    ]);
    expect(await columns(db, 'tips_seen')).toEqual(['tip_id', 'at']);
  });

  it('never stores a date of birth or a recording (FR-044, FR-026)', async () => {
    const db = memoryDb();
    await migrate(db);
    for (const t of TABLES) {
      for (const c of await columns(db, t)) expect(c).not.toMatch(/birth|dob|audio|recording/i);
    }
  });

  it('is idempotent: running again changes nothing', async () => {
    const db = memoryDb();
    await migrate(db);
    await db.runAsync("INSERT INTO completions (lesson_id) VALUES ('l1')");
    const n = MIGRATIONS.length;
    expect(await migrate(db)).toEqual({ from: n, to: n });
    expect(await db.getAllAsync('SELECT lesson_id FROM completions')).toEqual([
      { lesson_id: 'l1' },
    ]);
  });

  it('upgrades a version-1 database to the latest, keeping its data', async () => {
    const db = memoryDb();
    await migrate(db, MIGRATIONS.slice(0, 1));
    await db.runAsync("INSERT INTO completions (lesson_id) VALUES ('l1')");
    expect(await migrate(db)).toEqual({ from: 1, to: MIGRATIONS.length });
    expect(await db.getAllAsync('SELECT lesson_id FROM completions')).toEqual([
      { lesson_id: 'l1' },
    ]);
  });

  it('starts the content cursor at revision 0', async () => {
    const db = memoryDb();
    await migrate(db);
    expect(await db.getFirstAsync('SELECT last_revision FROM content_cursor')).toEqual({
      last_revision: 0,
    });
  });

  it('enforces single-row tables and valid JSON', async () => {
    const db = memoryDb();
    await migrate(db);
    await db.runAsync(
      "INSERT INTO identity (id, identity_id, is_anonymous, device_id) VALUES (1, 'a', 1, 'd')",
    );
    await expect(
      db.runAsync(
        "INSERT INTO identity (id, identity_id, is_anonymous, device_id) VALUES (2, 'b', 1, 'd')",
      ),
    ).rejects.toThrow();
    await expect(
      db.runAsync("INSERT INTO settings (key, value) VALUES ('k', 'not json')"),
    ).rejects.toThrow();
    await expect(
      db.runAsync(
        "INSERT INTO age_screen (id, admitted, band, policy_version, at) VALUES (1, 1, 'child', '1.0.0', 'x')",
      ),
    ).rejects.toThrow();
  });

  it('rolls back a failing migration completely', async () => {
    const db = memoryDb();
    const broken = [
      ...MIGRATIONS,
      {
        version: MIGRATIONS.length + 1,
        name: 'broken',
        sql: 'CREATE TABLE extra (x); INSERT INTO nope VALUES (1);',
      },
    ];
    await expect(migrate(db, broken)).rejects.toThrow();
    expect(
      (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version,
    ).toBe(MIGRATIONS.length);
    expect(
      await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name = 'extra'"),
    ).toBeNull();
  });

  it('refuses a database newer than the app, and misnumbered migrations', async () => {
    const db = memoryDb();
    await db.execAsync('PRAGMA user_version = 9');
    await expect(migrate(db)).rejects.toThrow(MigrationError);
    await expect(migrate(memoryDb(), [{ version: 2, name: 'x', sql: '' }])).rejects.toThrow(
      MigrationError,
    );
  });
});
