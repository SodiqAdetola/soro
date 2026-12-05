// Hybrid logical clock (research A8; contracts/engine-api.md "Sync merge"; T072).
//
// An HLC is the string `<wallMs:15 digits>.<counter:5 digits>.<deviceId>`. The fixed-width
// numbers make plain string order equal clock order: wall time, then counter, then device ID,
// which is the last-writer-wins tie-break. Device IDs use only `[A-Za-z0-9_-]`, so the order is
// the same in JavaScript and in Postgres with `COLLATE "C"` (backend `sync_push`).
//
// This module imports nothing, so the backend's Deno parity test can load it directly.

export type Hlc = string;

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 5;
const MAX_COUNTER = 10 ** COUNTER_DIGITS - 1;
const MAX_WALL = 10 ** WALL_DIGITS - 1;
const DEVICE_ID = /^[A-Za-z0-9_-]+$/;
const HLC_PATTERN = /^(\d{15})\.(\d{5})\.([A-Za-z0-9_-]*)$/;

const pad = (n: number, width: number) => String(n).padStart(width, '0');
const format = (wallMs: number, counter: number, deviceId: string): Hlc =>
  `${pad(wallMs, WALL_DIGITS)}.${pad(counter, COUNTER_DIGITS)}.${deviceId}`;

/** The clock before any event: lower than every HLC a device produces. */
export const HLC_ZERO: Hlc = format(0, 0, '');

export function isHlc(value: unknown): value is Hlc {
  return typeof value === 'string' && HLC_PATTERN.test(value);
}

export function parseHlc(h: Hlc): { wallMs: number; counter: number; deviceId: string } {
  const m = HLC_PATTERN.exec(h);
  if (!m) throw new Error('invalid HLC');
  return { wallMs: Number(m[1]), counter: Number(m[2]), deviceId: m[3]! };
}

/** -1, 0 or 1. The same as comparing the strings. */
export function compareHlc(a: Hlc, b: Hlc): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function hlcMax(a: Hlc, b: Hlc): Hlc {
  return a >= b ? a : b;
}

/**
 * The next clock value for an event on `deviceId`. It is always greater than `prev`, whatever
 * the wall clock does: when the wall clock is behind (regression, or a clock received from a
 * faster device), the counter moves on instead. Pass the highest HLC the device has seen,
 * including ones pulled from the server, as `prev`.
 */
export function hlcNow(prev: Hlc, wallMs: number, deviceId: string): Hlc {
  if (!DEVICE_ID.test(deviceId)) throw new Error('invalid device ID');
  const p = parseHlc(prev);
  const wall = Number.isFinite(wallMs) && wallMs >= 0 ? Math.min(Math.floor(wallMs), MAX_WALL) : 0;
  let ms = Math.max(p.wallMs, wall);
  let counter = ms === p.wallMs ? p.counter + 1 : 0;
  if (counter > MAX_COUNTER) {
    ms += 1;
    counter = 0;
  }
  return format(ms, counter, deviceId);
}
