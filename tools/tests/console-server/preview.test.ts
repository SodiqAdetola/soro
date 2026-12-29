// Spec 002 T086 (FR-031; contracts/local-api.md "Course preview"): the preview's lesson is what
// the lesson's pack carries (the same lesson, exercises, learning items, Tips and items, media
// paths aside), checked against a real `soro pack build --env dev`; the reads are language-scoped.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../../src/cli.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { buildConsoleFixtures, COURSE_ID } from '../fixtures/console/build.ts';
import { captureIo } from '../helpers/fake-backend.ts';
import { fakeSupabase, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, repoRoot, testApi } from './bridge.ts';

type Pack = {
  lesson: { lessonId: string };
  exercises: { exerciseId: string }[];
  items: { itemId: string; mediaPath?: string }[];
  learningItems: unknown[];
  tips: unknown[];
};

function builtPacks(courses: string) {
  const out = mkdtempSync(path.join(tmpdir(), 'soro-preview-packs-'));
  const keyDir = mkdtempSync(path.join(tmpdir(), 'soro-dev-key-'));
  return main(
    [
      'pack',
      'build',
      '--course',
      COURSE_ID,
      '--env',
      'dev',
      '--courses',
      courses,
      '--out',
      out,
      '--json',
    ],
    { repoRoot, env: { SORO_DEV_KEY_FILE: path.join(keyDir, 'key.json') }, homeDir: keyDir },
    captureIo().io,
  ).then((code) => ({ code, out }));
}

function packLesson(out: string, lessonId: string): Pack | undefined {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(d, e.name))
        : e.name === 'lesson.json'
          ? [path.join(d, e.name)]
          : [],
    );
  for (const f of walk(out)) {
    const p = JSON.parse(readFileSync(f, 'utf8')) as Pack;
    if (p.lesson.lessonId === lessonId) return p;
  }
  return undefined;
}

const withoutMedia = (p: Pack) => ({ ...p, items: p.items.map(({ mediaPath: _m, ...i }) => i) });

describe('course preview reads', () => {
  const fx = buildConsoleFixtures();
  const api = testApi({
    fetch: fakeSupabase(USERS).fetchFn,
    commands: [],
    operations: OPERATIONS,
    roots: { courses: fx.courses },
  });

  it('each lesson is what its pack carries', async () => {
    const built = await builtPacks(fx.courses);
    expect(built.code).toBe(0);
    for (const lessonId of ['l1', 'l3', 'r1', 'sr1', 'j1b']) {
      const pack = packLesson(built.out, lessonId);
      expect(pack, lessonId).toBeDefined();
      const r = await api(
        'GET',
        `/courses/${COURSE_ID}/preview/lessons/${lessonId}`,
        reviewerToken,
      );
      expect(withoutMedia(outcomeOf(r).data as Pack)).toEqual(withoutMedia(pack!));
    }
  });

  it('the outline is the course’s, with both profiles', async () => {
    const r = await api('GET', `/courses/${COURSE_ID}/preview/outline`, reviewerToken);
    const d = outcomeOf(r).data as {
      outline: { sections: { units: { unitId: string }[] }[] };
      profiles: { target: { languageCode: string }; base: { languageCode: string } };
      audio: boolean;
    };
    expect(d.outline.sections.flatMap((s) => s.units.map((u) => u.unitId))).toEqual([
      'u1',
      'u2',
      'u3',
    ]);
    expect(d.profiles.target.languageCode).toBe('zz-synthetic');
    expect(d.profiles.base.languageCode).toBe('en');
    expect(d.audio).toBe(true);
  });

  it('a picture or clip of the course plays through the bridge; nothing outside it', async () => {
    const items = JSON.parse(
      readFileSync(path.join(fx.courses, COURSE_ID, 'items.json'), 'utf8'),
    ) as { itemId: string; version: number; kind: string }[];
    const pic = items.find((i) => i.kind === 'image')!;
    const r = await api('GET', `/media/item/${pic.itemId}/${pic.version}`, reviewerToken);
    expect(r.status).toBe(200);
    expect('contentType' in r && r.contentType).toMatch(/^image\//);
    expect((await api('GET', `/media/item/no.such/1`, reviewerToken)).status).toBe(404);
  });

  it('an unknown lesson is not found; another language’s course is refused', async () => {
    expect(
      (await api('GET', `/courses/${COURSE_ID}/preview/lessons/nope`, reviewerToken)).status,
    ).toBe(404);
    expect((await api('GET', `/courses/other/preview/outline`, reviewerToken)).status).toBe(404);
    expect(existsSync(fx.courses)).toBe(true);
  });
});
