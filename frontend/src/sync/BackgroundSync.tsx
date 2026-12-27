// Background sync while the app is open (T080, T078, T190; SC-014): at start, on reconnect, on
// return to the foreground and every 60 seconds (startSync). Each run pushes and pulls progress,
// reads the content revision feed (withdrawals at once, corrections queued), downloads queued
// corrections the connection allows, restores missing packs of completed units (T296), and
// refreshes each installed course's outline.
// With no backend yet (no session before T092, or no configuration) a run does nothing, so the
// app keeps working offline from installed packs.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { backend, type Backend } from '../api/client.ts';
import { useDb } from '../db/context.tsx';
import type { Db } from '../db/index.ts';
import { currentNetwork, onReconnect } from '../net/network.ts';
import { expoStagingStore } from '../packs/expo-file-source.ts';
import { loadInstalledCourses } from '../packs/installed.ts';
import type { ManagerDeps } from '../packs/manager.ts';
import { refreshOutline } from '../packs/outline.ts';
import { restoreCompletedPacks } from '../packs/restore.ts';
import { sendQueuedReports } from './reports.ts';
import { networkSensitiveActive } from '../net/sensitive.ts';
import { backendOutlineRemote, backendPackRemote } from '../packs/remote.ts';
import { appTrustedKeys } from '../packs/trusted-keys.ts';
import { applyContentUpdates, processPendingUpdates, type Revision } from '../packs/updates.ts';
import { backendSync, exclusive, startSync, syncOnce } from './client.ts';

/** Manager dependencies for the app (also used by the downloads screen, T081). */
export function appManagerDeps(
  db: Db,
  b: Backend,
): ManagerDeps & {
  remote: ReturnType<typeof backendPackRemote>;
} {
  return {
    db,
    store: expoStagingStore,
    remote: backendPackRemote(b),
    network: currentNetwork,
    trustedKeys: appTrustedKeys(),
  };
}

export async function runSyncOnce(db: Db): Promise<void> {
  const b = backend();
  if (typeof b === 'string') return;
  if (!(await currentNetwork()).connected) return;
  // Under the sync lock (T101): never while signing in, signing out or deleting.
  await exclusive(() => syncOnce(db, backendSync(b)));
  await applyContentUpdates({
    db,
    fetchUpdates: (since) => b.rpc<Revision[]>('content_updates', { since_revision: since }),
  });
  const manager = appManagerDeps(db, b);
  const courses = await loadInstalledCourses({
    db,
    source: manager.store,
    trustedKeys: manager.trustedKeys,
  });
  await processPendingUpdates({
    manager,
    latestTarget: async (packId) => {
      const course = courses.find((c) =>
        [...c.lessons.values()].some((l) => l.pack.manifest.packId === packId),
      );
      if (!course) return null;
      return (
        (await manager.remote.listPacks(course.courseId)).find((p) => p.packId === packId) ?? null
      );
    },
  });
  // Keep completed units' packs: restore any that are missing, one at a time (T296; FR-105).
  await restoreCompletedPacks({
    manager,
    courses,
    listPacks: (courseId) => manager.remote.listPacks(courseId),
    busy: networkSensitiveActive,
  }).catch(() => {});
  // Problem reports (T280; FR-098): each queued report is sent once.
  await sendQueuedReports(db, (p) => b.rpc('report_problem', { p })).catch(() => {});
  const outlines = backendOutlineRemote(b);
  for (const c of courses) {
    await refreshOutline(
      { db, trustedKeys: manager.trustedKeys },
      outlines,
      c.courseId,
      c.outline.courseVersion,
    );
  }
}

export function BackgroundSync() {
  const db = useDb();
  useEffect(
    () =>
      startSync({
        run: () => runSyncOnce(db),
        onReconnect,
        onForeground: (cb) => {
          const sub = AppState.addEventListener('change', (s) => s === 'active' && cb());
          return () => sub.remove();
        },
        every: (ms, cb) => {
          const id = setInterval(cb, ms);
          return () => clearInterval(id);
        },
      }),
    [db],
  );
  return null;
}
