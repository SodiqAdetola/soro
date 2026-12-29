// The dev-only pack seed (T065). DEV BUILDS ONLY: metro.config.js resolves this module, and its
// generated data, to an empty module unless `app.config.ts` says the variant is `dev`, so
// neither the seed nor the dev signing key is in a production bundle.
//
// `scripts/build-dev-seed.ts` runs `soro pack build --course yo-from-en-dev --env dev` and writes
// `dev-seed.generated.ts` (gitignored) with the pack files and the dev public key. On first
// launch the seed installs those packs through the same verifyPack checks as any other pack
// (signature, hashes, approval). The dev key is trusted only here.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { resolvePackDir } from './locations.ts';
import { readInstalledPack } from './reader.ts';
import { installPack, type PackStore } from './store.ts';

export type DevSeed = {
  trustedKey: TrustedKey;
  /** A test build of one unit (`start:unit`): the app shows these packs and no others, so packs of
   * an earlier dev run or test build are removed. What the learner has done is kept. */
  only?: boolean;
  packs: { packId: string; packVersion: number; files: Record<string, string> }[];
};

/** The generated seed, or undefined when `build-dev-seed` has not been run. */
function generatedSeed(): DevSeed | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./dev-seed.generated.ts') as { DEV_SEED?: DevSeed }).DEV_SEED;
  } catch {
    return undefined;
  }
}

/** `seed` defaults to the generated seed; pass null for none. */
export function devTrustedKeys(seed: DevSeed | null | undefined = generatedSeed()): TrustedKey[] {
  return seed ? [seed.trustedKey] : [];
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error('invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export type SeedReport = { installed: string[]; skipped: string[]; refused: string[] };

/** Removes every installed pack that is not in the seed. */
async function removeOthers(db: Db, store: PackStore, seed: DevSeed): Promise<void> {
  const keep = new Set(seed.packs.map((p) => p.packId));
  const rows = await db.getAllAsync<{ pack_id: string; path: string }>(
    'SELECT pack_id, path FROM packs',
  );
  for (const row of rows.filter((r) => !keep.has(r.pack_id))) {
    await db.runAsync('DELETE FROM packs WHERE pack_id = ?', row.pack_id);
    await store.removeDir(resolvePackDir(store, row.path));
  }
}

/** True when the pack is recorded at this version and its files still read and verify, so a pack
 * whose files are missing or damaged is installed again. */
async function installedAndReadable(
  db: Db,
  store: PackStore,
  trustedKeys: readonly TrustedKey[],
  pack: { packId: string; packVersion: number },
): Promise<boolean> {
  const row = await db.getFirstAsync<{ pack_version: number; path: string }>(
    'SELECT pack_version, path FROM packs WHERE pack_id = ?',
    pack.packId,
  );
  if (row?.pack_version !== pack.packVersion) return false;
  const withdrawn = await db.getAllAsync<{ item_id: string }>(
    'SELECT item_id FROM withdrawn_items',
  );
  const read = await readInstalledPack(resolvePackDir(store, row.path), {
    source: store,
    withdrawnItemIds: new Set(withdrawn.map((w) => w.item_id)),
    trustedKeys,
  });
  return read.ok;
}

/** Installs every seed pack that is not already installed, readable, at the same version. */
export async function installDevSeed(
  db: Db,
  store: PackStore,
  trustedKeys: readonly TrustedKey[],
  seed: DevSeed | null | undefined = generatedSeed(),
): Promise<SeedReport> {
  const report: SeedReport = { installed: [], skipped: [], refused: [] };
  if (!seed) return report;
  for (const p of seed.packs) {
    if (await installedAndReadable(db, store, trustedKeys, p)) {
      report.skipped.push(p.packId);
      continue;
    }
    const files = new Map(Object.entries(p.files).map(([k, v]) => [k, hexToBytes(v)]));
    const r = await installPack(db, store, { ...p, files }, trustedKeys);
    (r.ok ? report.installed : report.refused).push(p.packId);
  }
  if (seed.only) await removeOthers(db, store, seed);
  return report;
}
