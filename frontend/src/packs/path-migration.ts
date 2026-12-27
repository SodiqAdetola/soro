// The start-up migration for T302: pack locations recorded as full paths become relative to the
// documents folder (locations.ts). Each pack is read and verified first: one that still reads is
// converted; one that no longer reads has its record and any remains removed, so it shows as not
// downloaded and is downloaded again (by the learner, or by the restore for a completed unit). It
// is not a learner delete, so nothing goes in `pack_deletions`. Rows already relative are left
// alone, so running it again does nothing.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { isFullPath, resolvePackDir, storedPackPath } from './locations.ts';
import { readInstalledPack } from './reader.ts';
import type { PackStore } from './store.ts';

export type PathMigrationReport = { converted: string[]; dropped: string[] };

export async function migratePackPaths(
  db: Db,
  store: PackStore,
  trustedKeys: readonly TrustedKey[],
): Promise<PathMigrationReport> {
  const report: PathMigrationReport = { converted: [], dropped: [] };
  const rows = (
    await db.getAllAsync<{ pack_id: string; path: string }>(
      'SELECT pack_id, path FROM packs ORDER BY pack_id',
    )
  ).filter((r) => isFullPath(r.path));
  if (!rows.length) return report;
  const withdrawn = new Set(
    (await db.getAllAsync<{ item_id: string }>('SELECT item_id FROM withdrawn_items')).map(
      (w) => w.item_id,
    ),
  );
  for (const row of rows) {
    const dir = resolvePackDir(store, row.path);
    const read = await readInstalledPack(dir, {
      source: store,
      withdrawnItemIds: withdrawn,
      trustedKeys,
    });
    if (read.ok && read.pack.manifest.packId === row.pack_id) {
      await db.runAsync(
        'UPDATE packs SET path = ? WHERE pack_id = ?',
        storedPackPath(store, dir),
        row.pack_id,
      );
      report.converted.push(row.pack_id);
    } else {
      await db.runAsync('DELETE FROM packs WHERE pack_id = ?', row.pack_id);
      await store.removeDir(dir);
      report.dropped.push(row.pack_id);
    }
  }
  return report;
}
