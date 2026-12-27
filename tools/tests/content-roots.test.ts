// T261 (TDD): where the private spine is (data-model.md "Spine"; contracts/tools-cli.md "Private
// content"): `--spine`, else `SORO_SPINE_FILE`, else `../spine/spine.json` beside the courses root.
// Courses under content/fixtures/ always use the fixture spine. Not found is an error.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spineFile } from '../src/lib/content-roots.ts';
import type { Context } from '../src/lib/command.ts';

function setup() {
  const repo = mkdtempSync(path.join(tmpdir(), 'soro-roots-'));
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  const fixture = path.join(repo, 'content/fixtures/spine/spine.json');
  mkdirSync(path.dirname(fixture), { recursive: true });
  writeFileSync(fixture, '{}');
  const courses = path.join(priv, 'content/courses');
  mkdirSync(courses, { recursive: true });
  const beside = path.join(priv, 'content/spine/spine.json');
  mkdirSync(path.dirname(beside), { recursive: true });
  writeFileSync(beside, '{}');
  const other = path.join(priv, 'other.json');
  writeFileSync(other, '{}');
  const ctx = (env: Record<string, string> = {}): Context => ({
    repoRoot: repo,
    env,
    homeDir: priv,
  });
  return { repo, courses, fixture, beside, other, ctx };
}

describe('spineFile', () => {
  it('--spine wins over everything', () => {
    const s = setup();
    const r = spineFile(
      { spine: s.other, courses: s.courses },
      s.ctx({ SORO_SPINE_FILE: s.beside }),
    );
    expect(r).toEqual({ ok: true, file: s.other });
  });

  it('then SORO_SPINE_FILE', () => {
    const s = setup();
    expect(spineFile({ courses: s.courses }, s.ctx({ SORO_SPINE_FILE: s.other }))).toEqual({
      ok: true,
      file: s.other,
    });
  });

  it('then ../spine/spine.json beside --courses or SORO_COURSES_ROOT', () => {
    const s = setup();
    expect(spineFile({ courses: s.courses }, s.ctx())).toEqual({ ok: true, file: s.beside });
    expect(spineFile({}, s.ctx({ SORO_COURSES_ROOT: s.courses }))).toEqual({
      ok: true,
      file: s.beside,
    });
  });

  it('a course under content/fixtures/ always uses the fixture spine', () => {
    const s = setup();
    const courseDir = path.join(s.repo, 'content/fixtures/zz-synthetic-dev');
    expect(spineFile({ spine: s.other, courses: s.courses }, s.ctx(), courseDir)).toEqual({
      ok: true,
      file: s.fixture,
    });
  });

  it('not found is an error, never a skipped check', () => {
    const s = setup();
    expect(spineFile({}, s.ctx())).toMatchObject({ ok: false, code: 'SPINE_NOT_FOUND' });
    expect(spineFile({ spine: path.join(s.repo, 'missing.json') }, s.ctx())).toMatchObject({
      ok: false,
      code: 'SPINE_NOT_FOUND',
    });
  });
});
