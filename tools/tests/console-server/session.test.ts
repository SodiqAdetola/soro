// Spec 002 T028: `GET /session` is the caller's own session; `GET /courses` lists the courses on
// disk whose target language is one of the caller's (FR-002).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';

function courses() {
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-courses-'));
  for (const [id, target] of [
    ['zz-a', 'zz-synthetic'],
    ['en-b', 'en'],
    ['xx-c', 'xx-other'],
  ] as const) {
    mkdirSync(path.join(dir, id));
    writeFileSync(
      path.join(dir, id, 'course.json'),
      JSON.stringify({
        courseId: id,
        targetLanguage: target,
        baseLanguage: 'en',
        version: '1.0.0',
      }),
    );
  }
  mkdirSync(path.join(dir, 'not-a-course'));
  return dir;
}

function call() {
  const backend = fakeSupabase(USERS);
  return testApi({
    fetch: backend.fetchFn,
    commands: [],
    operations: OPERATIONS,
    roots: { courses: courses() },
  });
}

describe('session and courses', () => {
  it('GET /config gives the backend’s public values, before sign-in', async () => {
    const r = await call()('GET', '/config', undefined);
    expect(outcomeOf(r)).toEqual({
      ok: true,
      data: { backendUrl: 'https://project.example', publishableKey: 'sb_publishable_x' },
      errors: [],
      warnings: [],
    });
  });

  it('GET /session returns the caller’s Session', async () => {
    const r = await call()('GET', '/session', reviewerToken);
    expect(outcomeOf(r)).toEqual({
      ok: true,
      data: {
        reviewerId: 'rev-zz-01',
        userId: 'user-rev',
        languages: ['zz-synthetic'],
        isMaintainer: false,
        expiresAt: '2026-12-27T13:00:00.000Z',
      },
      errors: [],
      warnings: [],
    });
  });

  it('GET /courses lists only courses in the caller’s languages', async () => {
    const api = call();
    const ids = (r: Awaited<ReturnType<typeof api>>) =>
      (outcomeOf(r).data as { courseId: string }[]).map((c) => c.courseId);
    expect(ids(await api('GET', '/courses', reviewerToken))).toEqual(['zz-a']);
    expect(ids(await api('GET', '/courses', maintainerToken))).toEqual(['en-b', 'zz-a']);
  });
});
