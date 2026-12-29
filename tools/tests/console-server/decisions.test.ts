// Spec 002 T037 (SC-005), written first: `POST /decisions` makes exactly the backend requests,
// and returns exactly the Outcome, of `soro review decide` with the same inputs.
import { describe, expect, it } from 'vitest';
import { reviewCommands } from '../../src/commands/review.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { contentBackend } from './content-backend.ts';
import { maintainerToken } from './auth-fixtures.ts';
import { parity } from './parity.ts';

const fx = () => buildConsoleFixtures();
const seed = () => fx().rows;
const setup = () => ({ courses: fx().courses });

async function check(
  argv: string[],
  body: Record<string, unknown>,
  opts: { conflictOn?: string } = {},
) {
  const r = await parity({
    argv: ['review', 'decide', '--course', COURSE_ID, ...argv],
    request: { method: 'POST', path: '/decisions', body: { courseId: COURSE_ID, ...body } },
    commands: (f) => reviewCommands(f),
    freshBackend: contentBackend(seed, opts),
    setup,
  });
  expect(r.bridge.status).toBe(200);
  expect(r.bridge.calls).toEqual(r.cli.calls);
  expect(r.bridge.outcome).toEqual(r.cli.outcome);
  return r;
}

describe('POST /decisions matches soro review decide', () => {
  it('approves every part of a learning item in the text pass', async () => {
    const r = await check(['--learning-item', 'li.wA', '--pass', 'text', '--approve'], {
      target: { learningItem: 'li.wA' },
      pass: 'text',
      decision: 'approve',
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.cli.calls.filter((c) => c.url.endsWith('content_review_decision'))).toHaveLength(2);
  });

  it('requests changes on a sentence with a note, leaving --except parts undecided', async () => {
    const r = await check(
      [
        '--sentence',
        's.p1',
        '--pass',
        'text',
        '--request-changes',
        '--note',
        'tone mark',
        '--except',
        'en.p1',
      ],
      {
        target: { sentence: 's.p1' },
        pass: 'text',
        decision: 'requestChanges',
        note: 'tone mark',
        except: ['en.p1'],
      },
    );
    expect(r.cli.outcome).toMatchObject({ ok: true, data: { undecided: ['en.p1'] } });
  });

  it('decides one item, and a chosen version of it (a take, audio pass)', async () => {
    await check(['--item', 'zz.wA', '--approve'], {
      target: { item: 'zz.wA' },
      pass: 'text',
      decision: 'approve',
    });
    const r = await check(['--item', 'zz.aG', '--version', '3', '--pass', 'audio', '--approve'], {
      target: { item: 'zz.aG' },
      version: 3,
      pass: 'audio',
      decision: 'approve',
    });
    expect(r.cli.outcome.ok).toBe(true);
  });

  it('the audio pass of a learning item decides its clips', async () => {
    const r = await check(['--learning-item', 'li.wG', '--pass', 'audio', '--approve'], {
      target: { learningItem: 'li.wG' },
      pass: 'audio',
      decision: 'approve',
    });
    expect(r.cli.outcome.ok).toBe(true);
  });

  it('when one part fails, reports what was decided, what failed and what is left (FR-017)', async () => {
    const r = await check(
      ['--learning-item', 'li.wA', '--pass', 'text', '--approve'],
      { target: { learningItem: 'li.wA' }, pass: 'text', decision: 'approve' },
      { conflictOn: 'en.wA' },
    );
    expect(r.cli.outcome).toMatchObject({
      ok: false,
      errors: [{ code: 'CONFLICT', itemId: 'en.wA' }],
      data: { failed: 'en.wA' },
    });
  });

  it('a stale decision (decided elsewhere first) returns the backend’s refusal unchanged', async () => {
    const r = await check(['--item', 'zz.wD', '--request-changes', '--note', 'x'], {
      target: { item: 'zz.wD' },
      pass: 'text',
      decision: 'requestChanges',
      note: 'x',
    });
    expect(r.cli.outcome).toMatchObject({ ok: false, errors: [{ code: 'CONFLICT' }] });
  });

  it('refuses requestChanges without a note, as the command does', async () => {
    const r = await check(['--item', 'zz.wA', '--request-changes'], {
      target: { item: 'zz.wA' },
      pass: 'text',
      decision: 'requestChanges',
    });
    expect(r.cli.outcome).toMatchObject({ ok: false, errors: [{ code: 'USAGE' }] });
    expect(r.cli.calls).toEqual([]);
  });

  it('refuses a course outside the reviewer’s languages before running anything', async () => {
    const r = await parity({
      argv: ['review', 'decide', '--course', COURSE_ID, '--item', 'zz.wA', '--approve'],
      request: {
        method: 'POST',
        path: '/decisions',
        body: {
          courseId: 'not-on-disk',
          target: { item: 'zz.wA' },
          pass: 'text',
          decision: 'approve',
        },
      },
      commands: (f) => reviewCommands(f),
      freshBackend: contentBackend(seed),
      setup,
      token: maintainerToken,
    });
    expect(r.bridge.status).toBe(404);
    expect(r.bridge.outcome.errors[0]).toMatchObject({ code: 'COURSE_NOT_FOUND' });
    expect(r.bridge.calls).toEqual([]);
  });
});
