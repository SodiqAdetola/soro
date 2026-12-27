// Spec 002 T030: the end-to-end fixture set and its fake backend. Built outside this repository,
// it serves the commands the console calls (here the real `review queue` over HTTP) and signs a
// reviewer in by email code, with no credential.
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../../src/cli.ts';
import { createAuth } from '../../src/console-server/auth.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { E2E_CODE, startFakeBackend } from '../fixtures/console/fake-backend.ts';
import { captureIo } from '../helpers/fake-backend.ts';
import { repoRoot } from './bridge.ts';

const fx = buildConsoleFixtures();
let backend: Awaited<ReturnType<typeof startFakeBackend>>;
beforeAll(async () => {
  backend = await startFakeBackend(fx);
});
afterAll(() => backend.close());

async function signIn(email: string) {
  await fetch(`${backend.url}/auth/v1/otp`, { method: 'POST', body: JSON.stringify({ email }) });
  const r = await fetch(`${backend.url}/auth/v1/verify`, {
    method: 'POST',
    body: JSON.stringify({ email, token: E2E_CODE, type: 'email' }),
  });
  return ((await r.json()) as { access_token: string }).access_token;
}

describe('console e2e fixtures', () => {
  it('are built outside this repository', () => {
    const rel = path.relative(realpathSync(repoRoot), realpathSync(fx.base));
    expect(rel.startsWith('..')).toBe(true);
  });

  it('sign a reviewer in by email code, and the bridge accepts the session', async () => {
    const token = await signIn('reviewer@example.test');
    const auth = createAuth({
      url: backend.url,
      publishableKey: 'e2e',
      fetch: (u, i) => fetch(u, i),
    });
    const r = await auth.authenticate(`Bearer ${token}`);
    expect(r.ok && r.session).toMatchObject({ reviewerId: 'rev-zz-01', isMaintainer: false });
    const learner = await auth.authenticate(`Bearer ${await signIn('learner@example.test')}`);
    expect(learner).toMatchObject({ ok: false, status: 403 });
  });

  it('serve the text review queue for u1 to the real command', async () => {
    const token = await signIn('reviewer@example.test');
    const io = captureIo();
    const code = await main(
      ['review', 'queue', '--by', 'sentence', '--pass', 'text', '--course', COURSE_ID, '--json'],
      {
        repoRoot,
        env: {
          SORO_BACKEND_URL: backend.url,
          SORO_BACKEND_PUBLISHABLE_KEY: 'e2e',
          SORO_ADMIN_ACCESS_TOKEN: token,
          SORO_COURSES_ROOT: fx.courses,
        },
        homeDir: fx.base,
      },
      io.io,
    );
    expect(code).toBe(0);
    const ids = (io.last().data as { sentenceId?: string; learningItemId?: string }[]).map(
      (u) => u.sentenceId ?? u.learningItemId,
    );
    // Sentences that share u1's items (tiles) are in review with them.
    expect(ids).toEqual(expect.arrayContaining(['li.wA', 'li.wB', 'li.wC', 's.p1']));
    for (const notInReview of ['li.wD', 'li.wE', 'li.wF', 'li.wG', 'li.wH']) {
      expect(ids).not.toContain(notInReview);
    }
  });

  it('hold three takes of a u2 clip in review, one trimmed with its master cached', () => {
    const takes = fx.rows.filter((r) => r.item_id === 'zz.aG' && r.approval_status === 'in_review');
    expect(takes.map((t) => t.version)).toEqual([2, 3, 4]);
    expect(takes.filter((t) => t.provenance.trim)).toHaveLength(1);
  });
});
