// Spec 002 T074 (SC-005): the spot-check operations match `soro review spot-check status` and
// `record`, with the reviewer taken from the session, never from the request.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spotCheckRecordCommand, spotCheckStatusCommand } from '../../src/commands/spot-check.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { parity } from './parity.ts';

const commands = () => [spotCheckStatusCommand, spotCheckRecordCommand];

describe('spot-check operations', () => {
  it('GET matches soro review spot-check status for the caller', async () => {
    const r = await parity({
      argv: [
        'review',
        'spot-check',
        'status',
        '--course',
        COURSE_ID,
        '--unit',
        'u3',
        '--reviewer',
        'rev-zz-01',
      ],
      request: { method: 'GET', path: `/courses/${COURSE_ID}/units/u3/spot-check` },
      commands,
      setup: () => ({ courses: buildConsoleFixtures().courses }),
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('POST records the same check as soro review spot-check record, as the caller', async () => {
    const dirs: string[] = [];
    const r = await parity({
      argv: [
        'review',
        'spot-check',
        'record',
        '--course',
        COURSE_ID,
        '--unit',
        'u2',
        '--reviewer',
        'rev-zz-01',
        '--result',
        'problemsFixed',
        '--note',
        'two clips redone',
      ],
      request: {
        method: 'POST',
        path: `/courses/${COURSE_ID}/units/u2/spot-check`,
        body: { result: 'problemsFixed', note: 'two clips redone' },
      },
      commands,
      setup: () => {
        const courses = buildConsoleFixtures().courses;
        dirs.push(courses);
        return { courses };
      },
    });
    const withoutAt = (o: unknown) => ({ ...(o as Record<string, unknown>), at: '<at>' });
    expect(r.cli.outcome.ok).toBe(true);
    expect(withoutAt(r.bridge.outcome.data)).toEqual(withoutAt(r.cli.outcome.data));
    expect(r.bridge.outcome.data).toMatchObject({ reviewerId: 'rev-zz-01', unitId: 'u2' });
    const written = dirs.map((d) =>
      (
        JSON.parse(readFileSync(path.join(d, COURSE_ID, 'spot-checks.json'), 'utf8')) as unknown[]
      ).map(withoutAt),
    );
    expect(written[1]).toEqual(written[0]);
  });

  it('a reviewer in the request body is refused: the reviewer is the session’s', async () => {
    const r = await parity({
      argv: ['review', 'spot-check', 'status', '--course', COURSE_ID, '--unit', 'u3'],
      request: {
        method: 'POST',
        path: `/courses/${COURSE_ID}/units/u3/spot-check`,
        body: { result: 'passed', reviewer: 'rev-someone-else' },
      },
      commands,
      setup: () => ({ courses: buildConsoleFixtures().courses }),
    });
    expect(r.bridge.status).toBe(400);
  });
});
