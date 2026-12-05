// A `Db` backed by Node's built-in SQLite, for running the app's SQL in Jest.
import { DatabaseSync } from 'node:sqlite';
import type { BindValue, Db } from '../../src/db/index.ts';

export function memoryDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  let depth = 0;
  return {
    raw,
    async execAsync(sql) {
      raw.exec(sql);
    },
    async runAsync(sql, ...params: BindValue[]) {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getFirstAsync<T>(sql: string, ...params: BindValue[]) {
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, ...params: BindValue[]) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async withTransactionAsync(task) {
      if (depth++ === 0) raw.exec('BEGIN');
      try {
        await task();
        if (depth === 1) raw.exec('COMMIT');
      } catch (e) {
        if (depth === 1) raw.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
}
