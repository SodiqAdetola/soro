// Reads and writes the device `settings` table (data-model.md §3). Values are JSON. The HLC is
// filled in by the sync client (T080, T101); settings sync per key, except micConsent.
import type { Db } from '../db/index.ts';

export type SettingValue = string | number | boolean | null;

export async function getSetting<T extends SettingValue>(
  db: Db,
  key: string,
  fallback: T,
): Promise<T> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key,
  );
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export async function setSetting(db: Db, key: string, value: SettingValue): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}
