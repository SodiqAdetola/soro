// Spec 002 T060 (SC-005): the dashboard's operations match `soro status` and `soro budget status`.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { budgetStatusCommand } from '../../src/commands/budget.ts';
import { contentPullCommand } from '../../src/commands/content-pull.ts';
import { statusCommand } from '../../src/commands/status.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { maintainerToken } from './auth-fixtures.ts';
import { contentBackend } from './content-backend.ts';
import { parity } from './parity.ts';

const seed = () => buildConsoleFixtures().rows;
const setup = () => ({ courses: buildConsoleFixtures().courses });

describe('dashboard operations', () => {
  it('GET /courses/:courseId/status matches soro status', async () => {
    const r = await parity({
      argv: ['status', '--course', COURSE_ID],
      request: { method: 'GET', path: `/courses/${COURSE_ID}/status` },
      commands: (f) => [statusCommand(f)],
      freshBackend: contentBackend(seed),
      setup,
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.calls).toEqual(r.cli.calls);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('with a unit, matches soro status --unit', async () => {
    const r = await parity({
      argv: ['status', '--course', COURSE_ID, '--unit', 'u2'],
      request: { method: 'GET', path: `/courses/${COURSE_ID}/status?unitId=u2` },
      commands: (f) => [statusCommand(f)],
      freshBackend: contentBackend(seed),
      setup,
    });
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
  });

  it('GET /budget matches soro budget status, for the maintainer only', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'soro-cost-'));
    writeFileSync(
      path.join(dir, 'log.jsonl'),
      JSON.stringify({
        task: 'tts.synthesize',
        env: 'dev',
        costUsd: 0.25,
        at: '2027-01-02T00:00:00Z',
      }) + '\n',
    );
    const env = { SORO_COST_LOG: path.join(dir, 'log.jsonl') };
    const r = await parity({
      argv: ['budget', 'status', '--month', '2027-01'],
      request: { method: 'GET', path: '/budget?month=2027-01' },
      commands: () => [budgetStatusCommand()],
      env,
      token: maintainerToken,
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.outcome).toEqual(r.cli.outcome);
    const reviewer = await parity({
      argv: ['budget', 'status', '--month', '2027-01'],
      request: { method: 'GET', path: '/budget?month=2027-01' },
      commands: () => [budgetStatusCommand()],
      env,
    });
    expect(reviewer.bridge.status).toBe(403);
  });

  // Added 2026-12-27: the draft page brings approved records into the course before drafting
  // sentences or voicing.
  it('POST /content/pull matches soro content pull, for the maintainer only', async () => {
    const pullSetup = () => {
      const f = buildConsoleFixtures();
      return { courses: f.courses, drafts: f.drafts };
    };
    const r = await parity({
      argv: ['content', 'pull', '--course', COURSE_ID],
      request: { method: 'POST', path: '/content/pull', body: { courseId: COURSE_ID } },
      commands: (f) => [contentPullCommand(f)],
      freshBackend: contentBackend(seed),
      setup: pullSetup,
      token: maintainerToken,
    });
    expect(r.cli.outcome.ok).toBe(true);
    expect(r.bridge.calls).toEqual(r.cli.calls);
    // Each side has its own copy of the roots, so their folder is left out of the comparison.
    const named = (o: typeof r.cli.outcome) =>
      JSON.parse(JSON.stringify(o).replace(/soro-console-e2e-[A-Za-z0-9]+/g, '<base>')) as unknown;
    expect(named(r.bridge.outcome)).toEqual(named(r.cli.outcome));
    const reviewer = await parity({
      argv: ['content', 'pull', '--course', COURSE_ID],
      request: { method: 'POST', path: '/content/pull', body: { courseId: COURSE_ID } },
      commands: (f) => [contentPullCommand(f)],
      freshBackend: contentBackend(seed),
      setup: pullSetup,
    });
    expect(reviewer.bridge.status).toBe(403);
  });
});
