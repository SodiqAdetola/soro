// The device database (T046; data-model.md §3). SQLite via expo-sqlite, with ordered migrations
// tracked in PRAGMA user_version. Each migration runs in one transaction, so a failed migration
// leaves the database as it was.
import init from './migrations/001_init.sql';
import curriculum from './migrations/002_curriculum.sql';
import sync from './migrations/003_sync.sql';
import identity from './migrations/004_identity.sql';
import review from './migrations/005_review.sql';

export type BindValue = string | number | null | Uint8Array;

/** The subset of expo-sqlite's SQLiteDatabase the app uses (so tests can use another driver). */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(
    sql: string,
    ...params: BindValue[]
  ): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(sql: string, ...params: BindValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: BindValue[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export type Migration = { version: number; name: string; sql: string };

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: '001_init', sql: init },
  { version: 2, name: '002_curriculum', sql: curriculum },
  { version: 3, name: '003_sync', sql: sync },
  { version: 4, name: '004_identity', sql: identity },
  { version: 5, name: '005_review', sql: review },
];

export const DATABASE_NAME = 'soro.db';

export class MigrationError extends Error {}

/** Applies every migration newer than the database's user_version. Returns the versions. */
export async function migrate(db: Db, migrations: readonly Migration[] = MIGRATIONS) {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1)
      throw new MigrationError(`migration ${m.name} must be version ${i + 1}`);
  });
  const from =
    (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  const latest = migrations.length;
  if (from > latest) {
    throw new MigrationError(`database version ${from} is newer than this app (${latest})`);
  }
  for (const m of migrations.slice(from)) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(m.sql);
      await db.execAsync(`PRAGMA user_version = ${m.version}`);
    });
  }
  return { from, to: latest };
}

/** Opens the app database and brings it up to date. */
export async function openAppDatabase(): Promise<Db> {
  const SQLite = await import('expo-sqlite');
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  await migrate(db as unknown as Db);
  return db as unknown as Db;
}
