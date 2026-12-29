// Spec 002 T040 (SC-005): the text review list makes exactly the backend requests of `soro review
// queue --by sentence --pass text`, and its entries are that output for the unit, as
// data-model.md `TextReviewEntry` (roles, directions, validation summary), in the caller's
// languages only. `POST /corrections` matches `soro review correct`.
import { describe, expect, it } from 'vitest';
import { checkCommand } from '../../src/commands/check.ts';
import { reviewCommands } from '../../src/commands/review.ts';
import { toTextReviewEntries } from '../../src/console-server/ops/text-review.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { maintainerToken, reviewerToken } from './auth-fixtures.ts';
import { contentBackend } from './content-backend.ts';
import { outcomeOf, testApi } from './bridge.ts';
import { fakeSupabase, USERS } from './auth-fixtures.ts';
import { parity } from './parity.ts';

const NOW = new Date('2026-12-27T12:00:00Z');
const commands = (f: Parameters<typeof reviewCommands>[0]) => [
  ...reviewCommands(f, () => NOW),
  checkCommand(f, () => NOW),
];
const seed = () => buildConsoleFixtures().rows;
const setup = () => ({ courses: buildConsoleFixtures().courses });

type Entry = {
  kind: string;
  id: string;
  unitId: string;
  parts: {
    role: string;
    direction?: string;
    itemId: string;
    status: string;
    writingDirection: string;
    lang: string;
    text: string;
  }[];
  validation: { score: number; verdict: string; failedChecks: string[] };
  allPartsInReview: boolean;
};

describe('text review list (GET …/review?pass=text)', () => {
  it('makes the CLI’s backend requests and returns its entries for the unit', async () => {
    const r = await parity({
      argv: ['review', 'queue', '--by', 'sentence', '--pass', 'text', '--course', COURSE_ID],
      request: { method: 'GET', path: `/courses/${COURSE_ID}/units/u1/review?pass=text` },
      commands,
      freshBackend: contentBackend(seed),
      setup,
    });
    expect(r.bridge.calls).toEqual(r.cli.calls);
    const courses = setup().courses;
    const expected = toTextReviewEntries(r.cli.outcome.data as never, {
      courseDir: `${courses}/${COURSE_ID}`,
      unitId: 'u1',
      repoRoot: (await import('./bridge.ts')).repoRoot,
    });
    expect(r.bridge.outcome).toEqual({ ok: true, data: expected, errors: [], warnings: [] });
    const entries = r.bridge.outcome.data as Entry[];
    expect(entries.map((e) => e.id)).toEqual(
      expect.arrayContaining(['li.wA', 'li.wB', 'li.wC', 's.p1']),
    );
    expect(entries.every((e) => e.unitId === 'u1')).toBe(true);
  });

  it('maps every part with its role, direction, writing direction and validation', async () => {
    const r = await parity({
      argv: ['review', 'queue', '--by', 'sentence', '--pass', 'text', '--course', COURSE_ID],
      request: { method: 'GET', path: `/courses/${COURSE_ID}/units/u1/review?pass=text` },
      commands,
      freshBackend: contentBackend(seed),
      setup,
    });
    const entries = r.bridge.outcome.data as Entry[];
    const s = entries.find((e) => e.id === 's.p1')!;
    expect(s.kind).toBe('sentence');
    expect(s.parts.find((p) => p.itemId === 'zz.p1')).toMatchObject({
      role: 'sentence',
      writingDirection: 'rtl',
      lang: 'und',
    });
    expect(s.parts.find((p) => p.itemId === 'en.p1')).toMatchObject({
      role: 'translation',
      writingDirection: 'ltr',
    });
    expect(s.parts.filter((p) => p.role === 'tile').every((p) => p.direction)).toBe(true);
    const li = entries.find((e) => e.id === 'li.wA')!;
    expect(li).toMatchObject({ kind: 'learningItem', allPartsInReview: true });
    expect(li.parts.map((p) => p.role)).toEqual(['form', 'meaning']);
    // Text exactly as stored (FR-019).
    const stored = seed().find((x) => x.item_id === 'zz.wA')!.text;
    expect(li.parts[0]!.text).toBe(stored);
    expect(li.validation).toMatchObject({
      verdict: expect.any(String),
      failedChecks: expect.any(Array),
    });
  });

  it('refuses a course outside the reviewer’s languages, and an unknown pass', async () => {
    const backend = fakeSupabase(USERS);
    const api = testApi({
      fetch: backend.fetchFn,
      commands: commands(backend.fetchFn),
      operations: (await import('../../src/console-server/routes.ts')).OPERATIONS,
      roots: setup(),
    });
    expect(
      (await api('GET', `/courses/${COURSE_ID}/units/u1/review?pass=both`, reviewerToken)).status,
    ).toBe(400);
    const other = await api('GET', `/courses/en-only/units/u1/review?pass=text`, reviewerToken);
    expect(other.status).toBe(404);
    expect(outcomeOf(other).errors[0]!.code).toBe('COURSE_NOT_FOUND');
  });
});

describe('POST /corrections matches soro review correct', () => {
  it('same backend requests and outcome, for the maintainer', async () => {
    const r = await parity({
      argv: ['review', 'correct', '--item', 'zz.wA', '--text', 'בָּכ'],
      request: {
        method: 'POST',
        path: '/corrections',
        body: { courseId: COURSE_ID, itemId: 'zz.wA', text: 'בָּכ' },
      },
      commands,
      freshBackend: contentBackend(seed),
      setup,
      token: maintainerToken,
    });
    expect(r.cli.outcome).toMatchObject({
      ok: true,
      data: { itemId: 'zz.wA', version: 2, editedFrom: 1 },
    });
    expect(r.bridge.calls).toEqual(r.cli.calls);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('is owner-only', async () => {
    const r = await parity({
      argv: ['review', 'correct', '--item', 'zz.wA', '--text', 'x'],
      request: {
        method: 'POST',
        path: '/corrections',
        body: { courseId: COURSE_ID, itemId: 'zz.wA', text: 'x' },
      },
      commands,
      freshBackend: contentBackend(seed),
      setup,
    });
    expect(r.bridge.status).toBe(403);
    expect(r.bridge.calls).toEqual([]);
  });
});
