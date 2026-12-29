// The console saves the content repository after what it changes (2026-12-29; saver.ts):
// GET /content/saved, and which calls ask for a save. The saver itself is tested in
// tools/tests/content-repo.test.ts.
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { createSaver } from '../../src/console-server/saver.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';
import { allCommands, fullHandler } from './full-backend.ts';

function setup() {
  const fx = buildConsoleFixtures();
  const handler = fullHandler(fx.rows, fx.reports);
  const backend = fakeSupabase(USERS, (c) => handler(c));
  const ran: [string, unknown][] = [];
  const saver = createSaver({
    now: () => 0,
    delayMs: 60_000,
    run: () => (name, values) => {
      ran.push([name, values]);
      return Promise.resolve({ ok: true, errors: [], warnings: [] });
    },
  });
  const api = testApi({
    fetch: backend.fetchFn,
    commands: allCommands(backend.fetchFn),
    operations: OPERATIONS,
    roots: { courses: fx.courses, drafts: fx.drafts, cache: fx.cache },
    homeDir: fx.base,
    saver,
  });
  return { api, saver, ran };
}
const decision = {
  courseId: COURSE_ID,
  target: { learningItem: 'li.wA' },
  pass: 'text',
  decision: 'approve',
};

describe('saving the content repository from the console', () => {
  it('a decision is brought into the course and saved, and GET /content/saved says so', async () => {
    const { api, saver, ran } = setup();
    const state = async () =>
      (outcomeOf(await api('GET', '/content/saved', maintainerToken)).data as { state: string })
        .state;
    expect(await state()).toBe('idle');
    await api('POST', '/decisions', maintainerToken, decision);
    expect(await state()).toBe('saving');
    await saver.flush();
    expect(ran).toEqual([
      ['content pull', { course: COURSE_ID }],
      ['content save', { message: 'Review console: review decisions' }],
    ]);
    expect(await state()).toBe('saved');
  });

  it('reading saves nothing, and only the maintainer may ask', async () => {
    const { api, saver, ran } = setup();
    await api('GET', `/courses/${COURSE_ID}/status`, maintainerToken);
    await saver.flush();
    expect(ran).toEqual([]);
    expect((await api('GET', '/content/saved', reviewerToken)).status).toBe(403);
  });
});
