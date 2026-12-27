// Problem reports on the device (T280; FR-098; data-model.md `report_outbox`;
// contracts/backend-api.md `report_problem`). A report holds only the reason, the course, lesson,
// pack version, exercise, the exercise's content items and, for a typed answer, the answer as
// typed (NFC; never over 200 characters, because the answer field stops there, T292). No identity,
// device ID or HLC. Its ID is a fresh UUIDv4, which encodes no time. The payload queued is exactly
// what the report sheet showed. At most 20 a day, counted on the device only. Sent once by the
// background sync; then the payload is cleared and the ID replaced by a random value, and the row
// stays until its day ends only to count. A report the server refuses with RATE_LIMITED is dropped
// quietly, with no retry. Sending never touches the lesson or progress.
import { BackendError } from '../api/client.ts';
import type { Db } from '../db/index.ts';

export const DAILY_REPORT_LIMIT = 20;
export type ReportReason = 'wrongAccepted' | 'correctRejected' | 'audioWrong' | 'other';
export const REPORT_REASONS: readonly ReportReason[] = [
  'wrongAccepted',
  'correctRejected',
  'audioWrong',
  'other',
];

export type ReportPayload = {
  reportId: string;
  languageCode: string;
  courseId: string;
  lessonId: string;
  packVersion: number;
  exerciseId: string;
  itemIds: string[];
  reason: ReportReason;
  typedAnswer: string | null;
};

type RandomFill = (bytes: Uint8Array) => Uint8Array;
function randomFill(): RandomFill {
  const c = (globalThis as { crypto?: { getRandomValues?: RandomFill } }).crypto;
  if (c?.getRandomValues) return (b) => c.getRandomValues!(b);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('expo-crypto') as { getRandomValues: RandomFill }).getRandomValues;
}

/** RFC 9562 version 4: random, so it encodes no time. */
export function uuidv4(fill: RandomFill = randomFill()): string {
  const b = fill(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The report for an answered exercise. Only a typed answer is included, as typed (NFC). */
export function reportPayload(
  base: Omit<ReportPayload, 'reportId' | 'reason' | 'typedAnswer'>,
  reason: ReportReason,
  input: { kind: 'typed' | 'tiles' | 'selected' | 'spoken'; value?: string },
): ReportPayload {
  return {
    reportId: uuidv4(),
    ...base,
    itemIds: [...base.itemIds],
    reason,
    typedAnswer: input.kind === 'typed' && input.value ? input.value.normalize('NFC') : null,
  };
}

/** Today's date (UTC), the only date a report row keeps. */
export const reportDay = (now: Date = new Date()) => now.toISOString().slice(0, 10);

export async function reportsLeftToday(db: Db, day = reportDay()): Promise<number> {
  const n =
    (
      await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM report_outbox WHERE day = ?',
        day,
      )
    )?.n ?? 0;
  return Math.max(0, DAILY_REPORT_LIMIT - n);
}

/** Queues the report, unless the device's daily limit is reached: then nothing is queued. */
export async function queueReport(
  db: Db,
  payload: ReportPayload,
  day = reportDay(),
): Promise<'queued' | 'limit'> {
  // Sent rows from earlier days have done their counting.
  await db.runAsync('DELETE FROM report_outbox WHERE payload IS NULL AND day < ?', day);
  if ((await reportsLeftToday(db, day)) <= 0) return 'limit';
  await db.runAsync(
    'INSERT INTO report_outbox (report_id, payload, day) VALUES (?, ?, ?) ON CONFLICT (report_id) DO NOTHING',
    payload.reportId,
    JSON.stringify(payload),
    day,
  );
  return 'queued';
}

/** Sends every queued report once. A failure other than RATE_LIMITED leaves the rest for the
 * next run. */
export async function sendQueuedReports(
  db: Db,
  send: (payload: ReportPayload) => Promise<unknown>,
): Promise<void> {
  const rows = await db.getAllAsync<{ report_id: string; payload: string }>(
    'SELECT report_id, payload FROM report_outbox WHERE payload IS NOT NULL ORDER BY rowid',
  );
  for (const row of rows) {
    try {
      await send(JSON.parse(row.payload) as ReportPayload);
    } catch (e) {
      if (!(e instanceof BackendError && e.code === 'RATE_LIMITED')) return;
    }
    await db.runAsync(
      'UPDATE report_outbox SET payload = NULL, report_id = ? WHERE report_id = ?',
      uuidv4(),
      row.report_id,
    );
  }
}
