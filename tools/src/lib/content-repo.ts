// Saving the private content repository (added 2026-12-29): commits what changed in the courses and
// drafts folders, and nothing else in the repository, then pushes the branch it is on. It never
// commits to main, never forces a push, and never commits in the middle of a merge or rebase. What
// cannot be pushed stays committed and goes with the next push.
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { isInside } from './paths.ts';

const exec = promisify(execFile);

export type RepoState = {
  top: string;
  branch: string | null;
  /** Changed or new files in the folders asked about. */
  changed: string[];
  /** Commits the remote branch does not have; null with no remote branch to compare with. */
  ahead: number | null;
  remote: boolean;
};

export type SaveResult =
  | { ok: true; saved: boolean; pushed: boolean; files: number; commit?: string }
  | { ok: false; code: SaveRefusal; message: string };
export type SaveRefusal =
  | 'NOT_A_REPOSITORY'
  | 'PUBLIC_REPOSITORY'
  | 'ON_MAIN'
  | 'GIT_BUSY'
  | 'COMMIT_FAILED'
  | 'PUSH_FAILED';

async function git(top: string, args: string[], timeout = 60_000) {
  const { stdout } = await exec('git', ['-C', top, ...args], {
    timeout,
    maxBuffer: 1 << 26,
    // Never waits for a password nobody will type.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
  });
  return stdout;
}

const reason = (e: unknown) => {
  const { stderr, message } = e as { stderr?: string; message: string };
  return (stderr?.trim() || message).split('\n').slice(-3).join(' ').slice(0, 300);
};

/** The repository holding `dirs`, and what in them is not saved. Undefined when it is not one. */
export async function contentRepoState(dirs: string[]): Promise<RepoState | undefined> {
  const real = dirs.filter((d) => existsSync(d)).map((d) => realpathSync(d));
  if (!real.length) return undefined;
  let top: string;
  try {
    top = realpathSync((await git(real[0]!, ['rev-parse', '--show-toplevel'])).trim());
  } catch {
    return undefined;
  }
  const inside = real.filter((d) => isInside(d, top)).map((d) => path.relative(top, d) || '.');
  const status = await git(top, ['status', '--porcelain', '-z', '-uall', '--', ...inside]);
  const entries = status.split('\0').filter(Boolean);
  const changed: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    changed.push(entries[i]!.slice(3));
    if (/^[RC]/.test(entries[i]!)) i++; // the name it had
  }
  const branch = (await git(top, ['branch', '--show-current'])).trim() || null;
  const remote = (await git(top, ['remote'])).trim() !== '';
  const ahead = await git(top, ['rev-list', '--count', '@{upstream}..HEAD']).then(
    (n) => Number(n),
    () => null,
  );
  return { top, branch, changed, ahead, remote };
}

export async function saveContentRepo(p: {
  dirs: string[];
  /** This public repository, which must never hold content. */
  repoRoot: string;
  message: string;
  push?: boolean;
}): Promise<SaveResult> {
  const refuse = (code: SaveRefusal, message: string): SaveResult => ({ ok: false, code, message });
  const s = await contentRepoState(p.dirs);
  if (!s) return refuse('NOT_A_REPOSITORY', 'the content folders are not in a git repository');
  if (existsSync(p.repoRoot) && s.top === realpathSync(p.repoRoot)) {
    return refuse('PUBLIC_REPOSITORY', 'the content folders are inside the public repository');
  }
  const gitDir = path.resolve(s.top, (await git(s.top, ['rev-parse', '--git-dir'])).trim());
  const busy = [
    'MERGE_HEAD',
    'rebase-merge',
    'rebase-apply',
    'CHERRY_PICK_HEAD',
    'index.lock',
  ].find((f) => existsSync(path.join(gitDir, f)));
  if (busy) return refuse('GIT_BUSY', `another git operation is not finished (${busy})`);
  if (!s.branch || s.branch === 'main' || s.branch === 'master') {
    return refuse('ON_MAIN', `the content repository is on ${s.branch ?? 'no branch'}`);
  }
  let commit: string | undefined;
  if (s.changed.length) {
    try {
      const paths = p.dirs
        .filter((d) => existsSync(d))
        .map((d) => path.relative(s.top, realpathSync(d)) || '.');
      await git(s.top, ['add', '--', ...paths]);
      // Only these folders, whatever else is staged.
      await git(s.top, ['commit', '-q', '-m', p.message, '--', ...paths]);
      commit = (await git(s.top, ['rev-parse', '--short', 'HEAD'])).trim();
    } catch (e) {
      return refuse('COMMIT_FAILED', reason(e));
    }
  }
  const done = (pushed: boolean): SaveResult => ({
    ok: true,
    saved: commit !== undefined,
    pushed,
    files: s.changed.length,
    ...(commit ? { commit } : {}),
  });
  if (p.push === false || !s.remote || (!commit && s.ahead === 0)) return done(false);
  try {
    const remote = (await git(s.top, ['remote'])).split('\n')[0]!;
    await git(s.top, s.ahead === null ? ['push', '-q', '-u', remote, s.branch] : ['push', '-q']);
    return done(true);
  } catch (e) {
    return refuse('PUSH_FAILED', `saved on this computer, but not pushed: ${reason(e)}`);
  }
}
