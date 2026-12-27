// Writing installed packs (T065 dev seed now; the pack manager, T077, adds staging and resume).
// A pack is written to its own directory and recorded in the `packs` table only after
// verifyPack accepts it, so the lesson runner never sees a pack that failed verification.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { resolvePackDir, storedPackPath, type DocumentsFolder } from './locations.ts';
import { readInstalledPack, type PackFileSource, type ReadPackResult } from './reader.ts';

/** Recorded pack locations are relative to its documents folder (T302). */
export interface PackStore extends PackFileSource, DocumentsFolder {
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
  await recordInstalledPack(db, store, {
    packId: pack.packId,
    packVersion: result.pack.manifest.packVersion,
    dir,
    bytes,
    now,
  });
  return result;
}

/** Records a verified pack directory as installed, then removes the version it replaces. Used by
 * the dev seed and by the pack manager (T077) once a staging directory is in place. The location
 * is recorded relative to the documents folder (T302; locations.ts). */
export async function recordInstalledPack(
  db: Db,
  store: Pick<PackStore, 'removeDir' | 'documentsUri'>,
  pack: {
    packId: string;
    packVersion: number;
    dir: string;
    bytes: number;
    now?: (() => Date) | undefined;
  },
): Promise<void> {
  const old = await db.getFirstAsync<{ path: string }>(
    'SELECT path FROM packs WHERE pack_id = ?',
    pack.packId,
  );
  await db.runAsync(
    'INSERT INTO packs (pack_id, pack_version, path, bytes, installed_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT (pack_id) DO UPDATE SET pack_version = excluded.pack_version, ' +
      'path = excluded.path, bytes = excluded.bytes, installed_at = excluded.installed_at',
    pack.packId,
    pack.packVersion,
    storedPackPath(store, pack.dir),
    pack.bytes,
    (pack.now ?? (() => new Date()))().toISOString(),
  );
  const oldDir = old && resolvePackDir(store, old.path);
  if (oldDir && oldDir !== resolvePackDir(store, storedPackPath(store, pack.dir))) {
    await store.removeDir(oldDir);
  }
}
