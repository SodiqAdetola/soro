// `soro content save` (added 2026-12-29): commits the courses and drafts folders of the private
// content repository and pushes its branch (lib/content-repo.ts). The console does this by itself
// after every approval and run (console-server/saver.ts).
import { failed, type Command } from '../lib/command.ts';
import { saveContentRepo } from '../lib/content-repo.ts';
import { coursesRoot, draftsRoot } from '../lib/paths.ts';

export const contentSaveCommand: Command = {
  name: 'content save',
  summary:
    'Commit the courses and drafts folders of the private content repository and push its branch (never main, never forced).',
  usage: 'soro content save [--message <text>] [--no-push] [--courses <dir>] [--drafts <dir>]',
  options: {
    message: { type: 'string' },
    'no-push': { type: 'boolean' },
    courses: { type: 'string' },
    drafts: { type: 'string' },
  },
  async run(values, ctx) {
    const courses = coursesRoot(values, ctx);
    const drafts = draftsRoot(values, ctx);
    if (!drafts.ok) return failed(drafts.code, drafts.message);
    const r = await saveContentRepo({
      dirs: [...(courses ? [courses] : []), drafts.dir],
      repoRoot: ctx.repoRoot,
      message: typeof values.message === 'string' ? values.message : 'Save content',
      push: !values['no-push'],
    });
    if (!r.ok) return failed(r.code, r.message);
    const { ok: _ok, ...data } = r;
    return { ok: true, data, errors: [], warnings: [] };
  },
};
