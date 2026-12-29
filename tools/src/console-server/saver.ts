// Saves the content repository by itself (added 2026-12-29). After every change the console makes
// (decisions, corrections, runs, spot checks, releases), it brings what is now approved into the
// course (`soro content pull`) and commits and pushes the content repository (`soro content save`).
// Changes close together are saved once, one save at a time. A failure never fails the change that
// caused it: it is kept as the state the dashboard shows, and the next change tries again.
import type { Outcome, Values } from '../lib/command.ts';

export type SaveState = {
  state: 'idle' | 'saving' | 'saved' | 'failed';
  at?: string;
  /** What was refused, for a failure: the command's code and message. */
  error?: { code: string; message?: string };
};

type Run = (token: string) => (name: string, values: Values) => Promise<Outcome>;

export type Saver = ReturnType<typeof createSaver>;

export function createSaver(deps: { run: Run; now: () => number; delayMs?: number }) {
  let state: SaveState = { state: 'idle' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let token = '';
  const courses = new Set<string>();
  const what = new Set<string>();

  async function save() {
    const pull = [...courses];
    const reasons = [...what].sort().join(', ');
    courses.clear();
    what.clear();
    state = { state: 'saving' };
    const run = deps.run(token);
    const at = () => new Date(deps.now()).toISOString();
    let failure: SaveState['error'];
    const note = (o: Outcome) => {
      if (o.ok) return;
      const e = o.errors[0];
      failure ??= { code: e?.code ?? 'FAILED', ...(e?.message ? { message: e.message } : {}) };
    };
    for (const course of pull) note(await run('content pull', { course }));
    // Even when a pull was refused: the change itself (a run's file) is worth saving.
    const saved = await run('content save', { message: `Review console: ${reasons}` });
    if (saved.ok || saved.errors[0]?.code !== 'NOT_A_REPOSITORY') note(saved);
    state = failure ? { state: 'failed', at: at(), error: failure } : { state: 'saved', at: at() };
  }

  const flush = async (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (running) await running;
    if (!what.size) return;
    running = save()
      .catch((e: unknown) => {
        state = {
          state: 'failed',
          at: new Date(deps.now()).toISOString(),
          error: { code: 'CRASH', message: (e as Error).message },
        };
      })
      .finally(() => (running = undefined));
    await running;
  };

  return {
    /** Something changed: save it shortly, with the latest session's token. */
    changed(c: { token: string; courseId?: string; reason: string }) {
      token = c.token;
      if (c.courseId) courses.add(c.courseId);
      what.add(c.reason);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), deps.delayMs ?? 3000);
      timer.unref();
    },
    /** Saves now what is waiting (the console is stopping, or a test). */
    flush,
    state: (): SaveState => (what.size && state.state !== 'saving' ? { state: 'saving' } : state),
  };
}
