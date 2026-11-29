// The sync outbox (T080; data-model.md `sync_outbox`, `sync_state`; research A8). Every progress
// write calls `appendOp` inside its own transaction, so the change and its op are saved together
// (FR-036). Ops are retried until the server acknowledges them, and never lost. An unsent
// putAttempt or putSetting is replaced by a newer one for the same key: the merge is last writer
// wins, so the older op could never win anyway.
//
// HLCs come from `sync_state.last_hlc`, which also absorbs every HLC pulled from the server, so a
// change made after seeing another device's change always wins over it.
import { HLC_ZERO, hlcMax, hlcNow, NEVER_SYNCED_SETTINGS, type SyncOp } from '@soro/engine';
import type { Db } from '../db/index.ts';
import { uuidv7 } from '../lib/uuidv7.ts';

/** An op without its envelope; `appendOp` adds `opId`, `hlc` and `deviceId`. */
export type OpBody = SyncOp extends infer O
  ? O extends SyncOp
    ? Omit<O, 'opId' | 'hlc' | 'deviceId'>
    : never
  : never;

/** This device's ID, created on first use (the identity row, T092, reuses it). */
export async function deviceId(db: Db): Promise<string> {
  const row = await db.getFirstAsync<{ device_id: string | null }>(
    'SELECT device_id FROM sync_state WHERE id = 1',
  );
  if (row?.device_id) return row.device_id;
  const id = uuidv7();
  await db.runAsync('UPDATE sync_state SET device_id = ? WHERE id = 1 AND device_id IS NULL', id);
  return (await db.getFirstAsync<{ device_id: string }>('SELECT device_id FROM sync_state'))!
    .device_id;
}

/** The next HLC on this device. Call inside the write's transaction. */
export async function nextHlc(db: Db, wallMs: number = Date.now()): Promise<string> {
  const dev = await deviceId(db);
  const row = await db.getFirstAsync<{ last_hlc: string | null }>(
    'SELECT last_hlc FROM sync_state WHERE id = 1',
  );
  const hlc = hlcNow(row?.last_hlc ?? HLC_ZERO, wallMs, dev);
  await db.runAsync('UPDATE sync_state SET last_hlc = ? WHERE id = 1', hlc);
  return hlc;
}

/** Moves the clock past an HLC seen from elsewhere (pulled rows, the server clock). */
export async function observeHlc(db: Db, seen: string): Promise<void> {
  const row = await db.getFirstAsync<{ last_hlc: string | null }>(
    'SELECT last_hlc FROM sync_state WHERE id = 1',
  );
  await db.runAsync(
    'UPDATE sync_state SET last_hlc = ? WHERE id = 1',
    hlcMax(row?.last_hlc ?? HLC_ZERO, seen),
  );
}

/** Appends an op. Returns its HLC, which the caller stores on the row it wrote. Call inside the
 * write's transaction. Settings that are never synced (micConsent) get an HLC but no op. */
export async function appendOp(db: Db, body: OpBody, wallMs?: number): Promise<string> {
  const hlc = await nextHlc(db, wallMs);
  if (body.kind === 'putSetting' && NEVER_SYNCED_SETTINGS.includes(body.key)) return hlc;
  if (body.kind === 'putAttempt') {
    await db.runAsync(
      "DELETE FROM sync_outbox WHERE sent_at IS NULL AND json_extract(op, '$.kind') = 'putAttempt' " +
        "AND json_extract(op, '$.lessonId') = ?",
      body.lessonId,
    );
  } else if (body.kind === 'putSetting') {
    await db.runAsync(
      "DELETE FROM sync_outbox WHERE sent_at IS NULL AND json_extract(op, '$.kind') = 'putSetting' " +
        "AND json_extract(op, '$.key') = ?",
      body.key,
    );
  }
  const op = { opId: uuidv7(), hlc, deviceId: await deviceId(db), ...body } as SyncOp;
  await db.runAsync(
    'INSERT INTO sync_outbox (op_id, op, created_hlc) VALUES (?, ?, ?)',
    op.opId,
    JSON.stringify(op),
    hlc,
  );
  return hlc;
}
