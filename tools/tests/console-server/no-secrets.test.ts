// Spec 002 T097 (SC-004; FR-004): every bridge response, across the operations, carries no
// provider key, no service-role key, no console token and no file-system path outside the
// configured roots. Run over HTTP, with a provider key in the (fake) Keychain.
import { homedir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuth } from '../../src/console-server/auth.ts';
import { newConsoleToken } from '../../src/console-server/console-token.ts';
import { createApi, OPERATIONS } from '../../src/console-server/routes.ts';
import { startConsoleServer, type ConsoleServer } from '../../src/console-server/server.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { BACKEND, fakeSupabase, maintainerToken, USERS } from './auth-fixtures.ts';
import { BACKEND_ENV, repoRoot } from './bridge.ts';
import { allCommands, fullHandler } from './full-backend.ts';
import { raw, type RawResponse } from './http.ts';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// A fake key in the provider's shape, built at run time so secret scanners do not flag the source.
const KEY = ['AI', 'za', 'SyD-fake-key-0123456789abcdefghijkl'].join('');
const fx = buildConsoleFixtures();
const token = newConsoleToken();
let server: ConsoleServer;
const responses: RawResponse[] = [];

beforeAll(async () => {
  const handler = fullHandler(fx.rows, fx.reports);
  const backend = fakeSupabase(USERS, (c) => handler(c));
  const dist = mkdtempSync(path.join(tmpdir(), 'soro-dist-'));
  writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');
  mkdirSync(path.join(dist, '_expo'));
  const api = createApi(
    {
      ctx: {
        repoRoot,
        env: {
          ...BACKEND_ENV,
          GEMINI_API_KEY: KEY,
          AI_LIVE: '1',
          SORO_COST_LOG: path.join(fx.base, 'log.jsonl'),
        },
        homeDir: fx.base,
      },
      commands: allCommands(backend.fetchFn),
      auth: createAuth({ ...BACKEND, fetch: backend.fetchFn }),
      roots: { courses: fx.courses, drafts: fx.drafts, cache: fx.cache },
      fetch: backend.fetchFn,
      publicConfig: { backendUrl: BACKEND.url, publishableKey: BACKEND.publishableKey },
      keychain: async () => ({ ok: true, key: KEY }),
    },
    OPERATIONS,
  );
  server = await startConsoleServer({ port: 0, staticDir: dist, token, api });
});
afterAll(() => server.close());

const headers = () => ({
  Origin: server.origin,
  'X-Soro-Console-Token': token.value,
  Authorization: `Bearer ${maintainerToken}`,
});
const call = async (method: string, p: string, body?: unknown) => {
  const r = await raw(server.port, {
    method,
    path: `/local/v1${p}`,
    headers: headers(),
    ...(body !== undefined ? { body } : {}),
  });
  responses.push(r);
  return r;
};

describe('no secrets in any bridge response (SC-004)', () => {
  it('across reads, decisions, reports, design, preview, media and refusals', async () => {
    const c = `/courses/${COURSE_ID}`;
    await call('GET', '/config');
    await call('GET', '/session');
    await call('GET', '/courses');
    await call('GET', `${c}/status`);
    await call('GET', '/budget');
    await call('GET', `${c}/units/u1/review?pass=text`);
    await call('GET', `${c}/units/u2/review?pass=audio`);
    await call('GET', '/media/clip/zz.aG/2');
    await call('GET', '/media/master/zz.aG/3');
    await call('GET', `${c}/units/u3/spot-check`);
    await call('GET', '/reports?status=open');
    await call('GET', `${c}/preview/outline`);
    await call('GET', `${c}/preview/lessons/l1`);
    await call('GET', '/design/spine');
    await call('POST', '/decisions', {
      courseId: COURSE_ID,
      target: { learningItem: 'li.wA' },
      pass: 'text',
      decision: 'approve',
    });
    await call('POST', '/takes/choose', { courseId: COURSE_ID, itemId: 'zz.aG', version: 3 });
    await call('POST', '/reports/accept-answer', {
      courseId: COURSE_ID,
      exerciseId: 'l1.e03',
      reportIds: ['3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f'],
      answer: 'בָּכָ',
    });
    await call('POST', '/jobs', { estimateId: 'x', confirmed: true });
    await call('POST', '/releases/build', { courseId: COURSE_ID });
    await call('GET', '/nowhere');
    await call('POST', '/decisions', { nonsense: true });
    expect(responses.filter((r) => r.status === 200).length).toBeGreaterThan(10);
    for (const r of responses) {
      const all = `${r.text}\n${JSON.stringify(r.headers)}`;
      expect(all).not.toContain(KEY);
      expect(all).not.toMatch(/AIza[0-9A-Za-z_-]{30,}/);
      expect(all).not.toMatch(/service_role|sb_secret_/);
      expect(all).not.toContain(token.value);
      expect(all).not.toContain(maintainerToken);
      // No path outside the configured roots: not the repository's, not the home folder's.
      expect(all).not.toContain(repoRoot);
      expect(all).not.toContain(homedir());
    }
  });
});
