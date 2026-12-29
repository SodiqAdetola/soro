// Spec 002 T097 (FR-006, SC-009): every write operation, run with the courses, drafts and cache
// roots outside this repository, leaves this repository's `git status --porcelain` unchanged.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { repoRoot, testApi } from './bridge.ts';
import { allCommands, fullHandler } from './full-backend.ts';

const status = () =>
  execFileSync('git', ['-C', repoRoot, 'status', '--porcelain'], { encoding: 'utf8' });

describe('the console writes nothing into this repository', () => {
  it('after every write operation, git status is unchanged', async () => {
    const before = status();
    const fx = buildConsoleFixtures();
    const handler = fullHandler(fx.rows, fx.reports);
    const backend = fakeSupabase(USERS, (c) => handler(c));
    const api = testApi({
      fetch: backend.fetchFn,
      commands: allCommands(backend.fetchFn),
      operations: OPERATIONS,
      roots: { courses: fx.courses, drafts: fx.drafts, cache: fx.cache },
      env: { SORO_COST_LOG: `${fx.base}/log.jsonl` },
      homeDir: fx.base,
    });
    const R = ['3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f', '9b1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6'];
    const writes: [string, string, unknown, string][] = [
      [
        'POST',
        '/decisions',
        {
          courseId: COURSE_ID,
          target: { learningItem: 'li.wA' },
          pass: 'text',
          decision: 'approve',
        },
        reviewerToken,
      ],
      [
        'POST',
        '/corrections',
        { courseId: COURSE_ID, itemId: 'zz.wB', text: 'בָּכ' },
        maintainerToken,
      ],
      [
        'POST',
        '/takes/choose',
        { courseId: COURSE_ID, itemId: 'zz.aG', version: 3 },
        reviewerToken,
      ],
      [
        'POST',
        '/takes/request',
        { courseId: COURSE_ID, itemId: 'zz.aG', note: 'too fast' },
        reviewerToken,
      ],
      ['POST', `/courses/${COURSE_ID}/units/u2/spot-check`, { result: 'passed' }, reviewerToken],
      [
        'POST',
        '/reports/accept-answer',
        { courseId: COURSE_ID, exerciseId: 'l1.e03', reportIds: R, answer: 'בָּכָ' },
        maintainerToken,
      ],
      [
        'POST',
        '/reports/resolve',
        {
          exerciseId: 'l4.e03',
          reportIds: ['5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'],
          resolution: 'noAction',
          note: 'fine',
        },
        reviewerToken,
      ],
      [
        'POST',
        '/content/correct',
        { itemId: 'zz.wH', text: 'כּפּ', reason: 'mark' },
        maintainerToken,
      ],
      ['POST', '/content/withdraw', { itemId: 'zz.wG', reason: 'unsafe' }, maintainerToken],
      ['POST', '/design/approve', { kind: 'spineSettings' }, maintainerToken],
      ['POST', '/releases/build', { courseId: COURSE_ID }, maintainerToken],
      ['POST', '/content/pull', { courseId: COURSE_ID }, maintainerToken],
    ];
    for (const [method, p, body, token] of writes) {
      const r = await api(method, p, token, body);
      expect(r.status, p).toBeLessThan(500);
    }
    expect(status()).toBe(before);
  });
});
