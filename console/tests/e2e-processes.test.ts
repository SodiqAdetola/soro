/**
 * @jest-environment node
 */
// The e2e teardown (added 2026-12-27): a server started for the e2e run is stopped as a whole
// process group, grandchildren included, so nothing is left running or holding the run's output
// open; a group that cannot be stopped fails the run, naming it.
import { groupAlive, spawnGroup, stopGroups } from '../e2e/processes.ts';

/** A tree like `pnpm soro console`: a parent whose child outlives a SIGTERM to the parent. */
const tree = () =>
  spawnGroup('sh', ['-c', 'sleep 60 & echo started; wait'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
const started = (child: ReturnType<typeof tree>) =>
  new Promise<void>((resolve) => child.stdout!.once('data', () => resolve()));

test('stops every process of the group, grandchildren included', async () => {
  const child = tree();
  await started(child);
  expect(groupAlive(child.pid!)).toBe(true);
  await stopGroups([{ name: 'server', child }]);
  expect(groupAlive(child.pid!)).toBe(false);
});

test('a process that ignores SIGTERM is killed; nothing is left', async () => {
  const child = spawnGroup(
    'sh',
    ['-c', "trap '' TERM; echo started; while true; do sleep 1; done"],
    {
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  await started(child);
  await stopGroups([{ name: 'stubborn', child }], 300);
  expect(groupAlive(child.pid!)).toBe(false);
});
