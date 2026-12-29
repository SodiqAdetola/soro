// The problem report's payload (T280; FR-098): what a report holds and how it is built from an
// answered exercise. Pure, so the lesson runner and the review console's preview can use it
// without the device's storage; sync/reports.ts queues and sends it.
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
