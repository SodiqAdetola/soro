// Writing installed packs (T065 dev seed now; the pack manager, T077, adds staging and resume).
// A pack is written to its own directory and recorded in the `packs` table only after
// verifyPack accepts it, so the lesson runner never sees a pack that failed verification.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { readInstalledPack, type PackFileSource, type ReadPackResult } from './reader.ts';

export interface PackStore extends PackFileSource {
  /** The directory URI for an installed pack, e.g. `<document>/packs/<packId>@<version>`. */
  packDir(name: string): string;
  writeFile(dir: string, relativePath: string, bytes: Uint8Array): Promise<void>;
  removeDir(dir: string): Promise<void>;
}

export type PackToInstall = {
  packId: string;
  packVersion: number;
  files: ReadonlyMap<string, Uint8Array>;
};

export async function installedVersion(db: Db, packId: string): Promise<number | undefined> {
  const row = await db.getFirstAsync<{ pack_version: number }>(
    'SELECT pack_version FROM packs WHERE pack_id = ?',
    packId,
  );
  return row?.pack_version;
}

/** Writes, verifies, then records a pack. A pack that fails verification is deleted again and
 * never recorded. A previously installed version is removed once the new one is recorded. */
export async function installPack(
  db: Db,
  store: PackStore,
  pack: PackToInstall,
  trustedKeys: readonly TrustedKey[],
  now: () => Date = () => new Date(),
): Promise<ReadPackResult> {
  const dir = store.packDir(`${pack.packId}@${pack.packVersion}`);
  await store.removeDir(dir);
  let bytes = 0;
  for (const [rel, data] of pack.files) {
    await store.writeFile(dir, rel, data);
    bytes += data.length;
  }
  const withdrawn = await db.getAllAsync<{ item_id: string }>(
    'SELECT item_id FROM withdrawn_items',
  );
  const result = await readInstalledPack(dir, {
    source: store,
    withdrawnItemIds: new Set(withdrawn.map((w) => w.item_id)),
    trustedKeys,
  });
  if (!result.ok || result.pack.manifest.packId !== pack.packId) {
    await store.removeDir(dir);
    return result.ok ? { ok: false, error: { code: 'MANIFEST_INVALID' } } : result;
  }
  const old = await db.getFirstAsync<{ path: string }>(
    'SELECT path FROM packs WHERE pack_id = ?',
    pack.packId,
  );
  await db.runAsync(
    'INSERT INTO packs (pack_id, pack_version, path, bytes, installed_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT (pack_id) DO UPDATE SET pack_version = excluded.pack_version, ' +
      'path = excluded.path, bytes = excluded.bytes, installed_at = excluded.installed_at',
    pack.packId,
    result.pack.manifest.packVersion,
    dir,
    bytes,
    now().toISOString(),
  );
  if (old && old.path !== dir) await store.removeDir(old.path);
  return result;
}
