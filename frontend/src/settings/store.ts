// Reads and writes the device `settings` table (data-model.md §3). Values are JSON. Every write
// gets an HLC and, except micConsent, a putSetting sync op in the same transaction (T080):
// settings sync per key, last writer wins.
import type { Db } from '../db/index.ts';
import { appendOp } from '../sync/outbox.ts';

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
  await db.withTransactionAsync(async () => {
    const hlc = await appendOp(db, { kind: 'putSetting', key, value });
    await db.runAsync(
      'INSERT INTO settings (key, value, hlc) VALUES (?, ?, ?) ' +
        'ON CONFLICT (key) DO UPDATE SET value = excluded.value, hlc = excluded.hlc',
      key,
      JSON.stringify(value),
      hlc,
    );
  });
}
