// Saving the private content repository (2026-12-29): only the content folders, never main, never
// forced, and the console's saver on top of it. Real git, in temporary repositories.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentSaveCommand } from '../src/commands/content-save.ts';
import { createSaver } from '../src/console-server/saver.ts';
import type { Outcome } from '../src/lib/command.ts';
import { contentRepoState, saveContentRepo } from '../src/lib/content-repo.ts';

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

function repo(branch = 'work') {
  const base = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  const remote = path.join(base, 'remote.git');
  const top = path.join(base, 'content-repo');
  execFileSync('git', ['init', '-q', '--bare', remote]);
  execFileSync('git', ['init', '-q', '-b', branch, top]);
  git(top, 'config', 'user.email', 'test@example.invalid');
  git(top, 'config', 'user.name', 'Test');
  git(top, 'config', 'commit.gpgsign', 'false');
  git(top, 'remote', 'add', 'origin', remote);
  const courses = path.join(top, 'content/courses');
  const drafts = path.join(top, 'content/drafts');
  for (const d of [courses, drafts]) {
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, 'a.json'), '1');
  }
  writeFileSync(path.join(top, 'notes.md'), 'mine');
  git(top, 'add', '-A');
  git(top, 'commit', '-qm', 'first');
  const save = (message = 'm') =>
    saveContentRepo({ dirs: [courses, drafts], repoRoot: '/nowhere', message });
  return { top, remote, courses, drafts, save };
}

describe('saving the content repository', () => {
  it('commits and pushes changed and new content, and leaves other work alone', async () => {
    const r = repo();
    writeFileSync(path.join(r.courses, 'a.json'), '2');
    writeFileSync(path.join(r.drafts, 'new clip.wav'), 'x');
    writeFileSync(path.join(r.top, 'notes.md'), 'not finished');
    git(r.top, 'add', 'notes.md');
    expect(await r.save('Approvals')).toMatchObject({
      ok: true,
      saved: true,
      pushed: true,
      files: 2,
    });
    expect(git(r.top, 'show', '--name-only', '--format=%s', 'HEAD').split('\n')).toEqual([
      'Approvals',
      '',
      'content/courses/a.json',
      'content/drafts/new clip.wav',
    ]);
    expect(git(r.top, 'status', '--porcelain')).toBe('M  notes.md');
    expect(git(r.remote, 'rev-parse', 'work')).toBe(git(r.top, 'rev-parse', 'HEAD'));
    expect(await r.save()).toMatchObject({ ok: true, saved: false, pushed: false, files: 0 });
  });

  it('never commits to main, nor in the middle of a merge', async () => {
    const main = repo('main');
    writeFileSync(path.join(main.courses, 'a.json'), '2');
    expect(await main.save()).toMatchObject({ ok: false, code: 'ON_MAIN' });
    const merging = repo();
    writeFileSync(path.join(merging.courses, 'a.json'), '2');
    writeFileSync(path.join(merging.top, '.git/MERGE_HEAD'), git(merging.top, 'rev-parse', 'HEAD'));
    expect(await merging.save()).toMatchObject({ ok: false, code: 'GIT_BUSY' });
    expect(git(merging.top, 'status', '--porcelain')).toBe('M content/courses/a.json');
  });

  it('a push refused by the remote is reported, never forced; the next save sends it', async () => {
    const r = repo();
    git(r.top, 'push', '-qu', 'origin', 'work');
    const other = `${r.top}-other`;
    execFileSync('git', ['clone', '-q', '-b', 'work', r.remote, other]);
    git(
      other,
      '-c',
      'user.name=O',
      '-c',
      'user.email=o@example.invalid',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'theirs',
    );
    git(other, 'push', '-q');
    const theirs = git(r.remote, 'rev-parse', 'work');
    writeFileSync(path.join(r.courses, 'a.json'), '2');
    expect(await r.save()).toMatchObject({ ok: false, code: 'PUSH_FAILED' });
    expect(git(r.remote, 'rev-parse', 'work')).toBe(theirs);
    expect(await contentRepoState([r.courses])).toMatchObject({ changed: [], ahead: 1 });
    git(r.top, 'pull', '-q', '--rebase');
    expect(await r.save()).toMatchObject({ ok: true, saved: false, pushed: true });
  });

  it('refuses the public repository and folders in none', async () => {
    const r = repo();
    expect(
      await saveContentRepo({ dirs: [r.courses], repoRoot: r.top, message: 'm' }),
    ).toMatchObject({ ok: false, code: 'PUBLIC_REPOSITORY' });
    const loose = mkdtempSync(path.join(tmpdir(), 'soro-loose-'));
    expect(
      await contentSaveCommand.run(
        { courses: loose, drafts: loose },
        { repoRoot: '/nowhere', env: {}, homeDir: '/x' },
      ),
    ).toMatchObject({ ok: false, errors: [{ code: 'NOT_A_REPOSITORY' }] });
  });
});

describe('the console’s saver', () => {
  const setup = (answer: (name: string) => Outcome) => {
    const calls: [string, string, unknown][] = [];
    const saver = createSaver({
      now: () => 0,
      delayMs: 60_000,
      run: (token) => (name, values) => {
        calls.push([token, name, values]);
        return Promise.resolve(answer(name));
      },
    });
    return { saver, calls };
  };
  const ok: Outcome = { ok: true, errors: [], warnings: [] };

  it('saves changes made close together once, pulling each course first', async () => {
    const { saver, calls } = setup(() => ok);
    expect(saver.state()).toEqual({ state: 'idle' });
    saver.changed({ token: 'a', courseId: 'c1', reason: 'decisions' });
    saver.changed({ token: 'b', courseId: 'c1', reason: 'decisions' });
    expect(saver.state()).toEqual({ state: 'saving' });
    await saver.flush();
    expect(calls).toEqual([
      ['b', 'content pull', { course: 'c1' }],
      ['b', 'content save', { message: 'Review console: decisions' }],
    ]);
    expect(saver.state()).toMatchObject({ state: 'saved' });
    await saver.flush();
    expect(calls).toHaveLength(2);
  });

  it('keeps a failure to show, and still saves the files', async () => {
    const { saver, calls } = setup((name) =>
      name === 'content pull'
        ? { ok: false, errors: [{ code: 'NETWORK', message: 'down' }], warnings: [] }
        : ok,
    );
    saver.changed({ token: 'a', courseId: 'c1', reason: 'a run' });
    await saver.flush();
    expect(calls.map((c) => c[1])).toEqual(['content pull', 'content save']);
    expect(saver.state()).toMatchObject({ state: 'failed', error: { code: 'NETWORK' } });
  });
});
