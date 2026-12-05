// T280 (TDD): problem reports on the device (FR-098; data-model.md `report_outbox`). The queued
// payload is exactly what the sheet showed; the ID is a fresh UUIDv4; at most 20 a day, counted on
// the device only; sent once, then the payload is cleared and the ID replaced; a report the server
// refuses with RATE_LIMITED is dropped quietly with no retry; offline, it waits.
import { BackendError } from '../../src/api/client.ts';
import { migrate } from '../../src/db/index.ts';
import {
  DAILY_REPORT_LIMIT,
  queueReport,
  reportPayload,
  reportsLeftToday,
  sendQueuedReports,
  uuidv4,
  type ReportPayload,
} from '../../src/sync/reports.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';

const UUIDV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAY = '2026-12-05';
async function setup() {
  const db = memoryDb();
  await migrate(db);
  return db;
}
const base = {
  languageCode: 'yo',
  courseId: 'yo-from-en',
  lessonId: 'l1',
  packVersion: 3,
  exerciseId: 'l1.e03',
  itemIds: ['en.w1', 'yo.w1'],
};
const rows = (db: Awaited<ReturnType<typeof setup>>) =>
  db.getAllAsync<{ report_id: string; payload: string | null; day: string }>(
    'SELECT * FROM report_outbox',
  );

describe('reports (T280)', () => {
  it('builds a payload with a fresh UUIDv4, the typed answer as typed (NFC), and no identity', () => {
    const p = reportPayload(base, 'correctRejected', { kind: 'typed', value: 'bé' });
    expect(p.reportId).toMatch(UUIDV4);
    expect(p.typedAnswer).toBe('bé');
    expect(Object.keys(p).sort()).toEqual(
      [
        'courseId',
        'exerciseId',
        'itemIds',
        'languageCode',
        'lessonId',
        'packVersion',
        'reason',
        'reportId',
        'typedAnswer',
      ].sort(),
    );
    expect(reportPayload(base, 'other', { kind: 'tiles', value: 'a b' }).typedAnswer).toBeNull();
    expect(reportPayload(base, 'audioWrong', { kind: 'spoken' }).typedAnswer).toBeNull();
    expect(uuidv4()).not.toBe(uuidv4());
  });

  it('sends a 200-character answer whole', () => {
    const answer = 'a'.repeat(200);
    expect(reportPayload(base, 'other', { kind: 'typed', value: answer }).typedAnswer).toBe(answer);
  });

  it('queues exactly the payload, offline, and sends it once', async () => {
    const db = await setup();
    const p = reportPayload(base, 'wrongAccepted', { kind: 'typed', value: 'x' });
    expect(await queueReport(db, p, DAY)).toBe('queued');
    expect(JSON.parse((await rows(db))[0]!.payload!)).toEqual(p);
    const sent: ReportPayload[] = [];
    await sendQueuedReports(db, async (x) => void sent.push(x));
    await sendQueuedReports(db, async (x) => void sent.push(x));
    expect(sent).toEqual([p]);
    const [row] = await rows(db);
    expect(row!.payload).toBeNull();
    expect(row!.report_id).not.toBe(p.reportId);
    expect(row!.day).toBe(DAY);
  });

  it('keeps a report when sending fails, and sends it next time', async () => {
    const db = await setup();
    await queueReport(db, reportPayload(base, 'other', { kind: 'selected' }), DAY);
    await sendQueuedReports(db, async () => {
      throw new Error('offline');
    });
    expect((await rows(db))[0]!.payload).not.toBeNull();
    let n = 0;
    await sendQueuedReports(db, async () => void n++);
    expect(n).toBe(1);
  });

  it('drops a report the server refuses with RATE_LIMITED, with no retry', async () => {
    const db = await setup();
    await queueReport(db, reportPayload(base, 'other', { kind: 'selected' }), DAY);
    let n = 0;
    const refuse = async () => {
      n++;
      throw new BackendError('RATE_LIMITED');
    };
    await sendQueuedReports(db, refuse);
    await sendQueuedReports(db, refuse);
    expect(n).toBe(1);
    expect((await rows(db))[0]!.payload).toBeNull();
  });

  it('counts 20 a day on the device: the 21st is refused and not queued; a new day starts again', async () => {
    const db = await setup();
    for (let i = 0; i < DAILY_REPORT_LIMIT; i++) {
      expect(await queueReport(db, reportPayload(base, 'other', { kind: 'selected' }), DAY)).toBe(
        'queued',
      );
    }
    await sendQueuedReports(db, async () => {}); // sent reports still count
    expect(await reportsLeftToday(db, DAY)).toBe(0);
    expect(await queueReport(db, reportPayload(base, 'other', { kind: 'selected' }), DAY)).toBe(
      'limit',
    );
    expect((await rows(db)).length).toBe(20);
    expect(await reportsLeftToday(db, '2026-12-06')).toBe(20);
  });
});
