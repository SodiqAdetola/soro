// The e2e servers' processes (added 2026-12-27). `pnpm soro console` and the fake backend each run
// as a tree (pnpm, then tsx, then node). Signalling only the pnpm at the top left the node below
// it running, holding the output Playwright inherited open, so the run never ended. Each server
// is therefore started in its own process group and stopped as a group: SIGTERM, then SIGKILL
// for whatever is left, and the stop fails loudly if any process of the group is still alive.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

/** Starts a command in a new process group (its pid is the group's id). */
export function spawnGroup(command: string, args: string[], options: SpawnOptions): ChildProcess {
  return spawn(command, args, { ...options, detached: true });
}

/** Whether any process of the group is still running. */
export function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    // ESRCH: no process left in the group. EPERM: one exists but is not ours, still alive.
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const signal = (pgid: number, sig: NodeJS.Signals) => {
  try {
    process.kill(-pgid, sig);
  } catch {
    // Already gone.
  }
};

async function waitGone(pgid: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!groupAlive(pgid)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return !groupAlive(pgid);
}

/** Stops every process of each child's group; throws naming any group still alive after it. */
export async function stopGroups(
  children: { name: string; child: ChildProcess }[],
  graceMs = 5000,
): Promise<void> {
  const groups = children.filter((c) => c.child.pid !== undefined);
  for (const { child } of groups) signal(child.pid!, 'SIGTERM');
  const left: string[] = [];
  for (const { name, child } of groups) {
    if (await waitGone(child.pid!, graceMs)) continue;
    signal(child.pid!, 'SIGKILL');
    if (!(await waitGone(child.pid!, 2000))) left.push(`${name} (process group ${child.pid})`);
  }
  // Their output pipes are ours: close them so nothing holds the run open.
  for (const { child } of groups) {
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
  if (left.length) throw new Error(`still running after the e2e run: ${left.join(', ')}`);
}
