// The pack manager (T077; contracts/lesson-pack.md "Rules the device enforces" 1–5; research A6
// and "R-06 results"; FR-038, FR-039, FR-059, FR-060; SC-020).
//
// A download goes to `packs/.staging/<packId>@<version>/`, which the lesson runner never reads:
//   1. Wi-Fi only (settings.wifiOnly) and free space are checked before any byte is fetched;
//   2. `manifest.json` and `manifest.sig` are fetched, then every listed file: files an installed
//      version already has with the same SHA-256 are copied locally, the rest are fetched;
//   3. each file is fetched with HTTP Range requests in chunks, appended as each chunk arrives,
//      and resumed from its size on disk, so a download killed at any point fetches no arrived
//      byte twice (platform resume data does not survive a kill: R-06);
//   4. a finished file whose hash does not match is fetched once more; then verifyPack checks
//      the signature, hashes and approvals of the whole staging directory;
//   5. the staging directory becomes `packs/<packId>@<version>/` with one rename, and only then
//      is the pack recorded in the `packs` table. The previous version is removed afterwards.
// A pack moved into place but not recorded (the app died in between) is verified and recorded
// on the next attempt. Signed URLs are short-lived, so each attempt asks for fresh ones.
import {
  packManifestSchema,
  sha256Hex,
  type PackManifest,
  type TrustedKey,
} from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import { getSetting } from '../settings/store.ts';
import { resolvePackDir } from './locations.ts';
import { readInstalledPack } from './reader.ts';
import { recordInstalledPack, type PackStore } from './store.ts';

/** File operations for staging, on top of the installed-pack store. */
export interface StagingStore extends PackStore {
  /** The staging directory for `<packId>@<version>`, under `packs/.staging/`. */
  stagingDir(name: string): string;
  /** Names (`<packId>@<version>`) of every directory in staging. */
  stagingNames(): Promise<string[]>;
  fileSize(dir: string, relativePath: string): Promise<number | null>;
  appendFile(dir: string, relativePath: string, bytes: Uint8Array): Promise<void>;
  removeFile(dir: string, relativePath: string): Promise<void>;
  dirExists(dir: string): Promise<boolean>;
  /** Renames a directory in one step. `to` must not exist. */
  moveDir(from: string, to: string): Promise<void>;
  /** Free space in bytes, or null when unknown. */
  freeBytes(): Promise<number | null>;
}

export type RangeResponse =
  { status: 206; bytes: Uint8Array; total: number } | { status: 416 } | { status: number };

/** The delivery backend: `pack-download-url` and the signed Storage URLs it returns. */
export interface PackRemote {
  signUrls(
    target: { packId: string; packVersion: number },
    paths: readonly string[],
  ): Promise<Record<string, string>>;
  /** GET `url` with `Range: bytes=start-end` (inclusive). */
  fetchRange(url: string, start: number, end: number): Promise<RangeResponse>;
}

export type NetworkState = {
  connected: boolean;
  type: 'wifi' | 'cellular' | 'other' | 'none' | 'unknown';
};

export type ManagerDeps = {
  db: Db;
  store: StagingStore;
  remote: PackRemote;
  network: () => Promise<NetworkState>;
  trustedKeys: readonly TrustedKey[];
  /** Bytes per Range request. At most one chunk in flight is lost when the app is killed. */
  chunkBytes?: number;
  now?: () => Date;
};

/** What `list_packs` says about a pack: shown before download (FR-059). */
export type PackTarget = { packId: string; packVersion: number; totalBytes: number };

export type DownloadError =
  'WIFI_REQUIRED' | 'OFFLINE' | 'STORAGE_FULL' | 'NETWORK' | 'VERIFY_FAILED';
export type DownloadResult = { ok: true } | { ok: false; error: DownloadError };

export const DEFAULT_CHUNK_BYTES = 64 * 1024;
const MANIFEST = 'manifest.json';
const SIGNATURE = 'manifest.sig';

class Failure extends Error {
  constructor(readonly code: DownloadError) {
    super(code);
  }
}

const isNoSpace = (e: unknown) =>
  e instanceof Error &&
  ((e as Error & { code?: unknown }).code === 'ENOSPC' ||
    /ENOSPC|no space|disk full|storage full/i.test(e.message));

/** Whether downloads may start now: online, and on Wi-Fi when Wi-Fi only is on (FR-059). */
export async function downloadAllowed(
  db: Db,
  network: () => Promise<NetworkState>,
): Promise<{ ok: true } | { ok: false; error: 'OFFLINE' | 'WIFI_REQUIRED' }> {
  const net = await network();
  if (!net.connected || net.type === 'none') return { ok: false, error: 'OFFLINE' };
  const wifiOnly = await getSetting(db, 'wifiOnly', false);
  if (wifiOnly && net.type !== 'wifi') return { ok: false, error: 'WIFI_REQUIRED' };
  return { ok: true };
}

export async function downloadPack(
  deps: ManagerDeps,
  target: PackTarget,
  opts: { onProgress?: (receivedBytes: number, totalBytes: number) => void } = {},
): Promise<DownloadResult> {
  const { db, store } = deps;
  const name = `${target.packId}@${target.packVersion}`;
  const finalDir = store.packDir(name);
  const staging = store.stagingDir(name);

  const installed = await db.getFirstAsync<{ pack_version: number; path: string }>(
    'SELECT pack_version, path FROM packs WHERE pack_id = ?',
    target.packId,
  );
  const installedDir = installed && resolvePackDir(store, installed.path);
  // Installed already, unless its files no longer read and verify: then it is downloaded again
  // (T302).
  if (
    installed &&
    installedDir &&
    installed.pack_version >= target.packVersion &&
    (await verifies(deps, target.packId, installedDir))
  ) {
    return { ok: true };
  }

  // Moved into place by an attempt that died before recording it.
  if (await store.dirExists(finalDir)) {
    if (await recordIfValid(deps, target.packId, finalDir)) return { ok: true };
    await store.removeDir(finalDir);
  }

  const allowed = await downloadAllowed(db, deps.network);
  if (!allowed.ok) return allowed;
  const free = await store.freeBytes();
  const staged = await stagedBytes(store, staging);
  if (free !== null && free < target.totalBytes - staged) {
    return { ok: false, error: 'STORAGE_FULL' };
  }

  try {
    const urls = new Map<string, string>();
    const sign = async (paths: string[]) => {
      const missing = paths.filter((p) => !urls.has(p));
      if (missing.length === 0) return;
      const signed = await deps.remote.signUrls(target, missing).catch(() => {
        throw new Failure('NETWORK');
      });
      for (const [p, u] of Object.entries(signed)) urls.set(p, u);
    };
    const progress = progressReporter(opts.onProgress, target.totalBytes);

    await sign([MANIFEST, SIGNATURE]);
    for (const p of [MANIFEST, SIGNATURE])
      await fetchFile(deps, staging, p, urls.get(p)!, undefined, progress);
    const manifest = await readManifest(store, staging);
    if (!manifest) throw new Failure('VERIFY_FAILED');

    const previous = installedDir
      ? await installedHashes(store, installedDir)
      : new Map<string, string>();
    const toFetch: PackManifest['files'] = [];
    for (const f of manifest.files) {
      const have = await store.fileSize(staging, f.path);
      if (have === f.bytes && sha256Hex(await store.readFile(staging, f.path)) === f.sha256) {
        progress.add(f.bytes);
        continue;
      }
      if (have !== null && have >= f.bytes) await store.removeFile(staging, f.path);
      if (installedDir && previous.get(f.path) === f.sha256 && have === null) {
        // The installed copy may be damaged (T302): a file it cannot give is fetched.
        const local = await store.readFile(installedDir, f.path).catch(() => undefined);
        if (local) {
          await store.writeFile(staging, f.path, local);
          progress.add(f.bytes);
          continue;
        }
      }
      toFetch.push(f);
    }

    await sign(toFetch.map((f) => f.path));
    for (const f of toFetch) {
      for (let attempt = 0; ; attempt++) {
        await fetchFile(deps, staging, f.path, urls.get(f.path)!, f.bytes, progress);
        if (sha256Hex(await store.readFile(staging, f.path)) === f.sha256) break;
        await store.removeFile(staging, f.path);
        progress.add(-f.bytes);
        if (attempt >= 1) throw new Failure('VERIFY_FAILED');
      }
    }

    // Rule 1–3: the whole staging directory is verified before it can become a lesson.
    if (!(await verifies(deps, target.packId, staging))) throw new Failure('VERIFY_FAILED');
  } catch (e) {
    if (e instanceof Failure) {
      if (e.code === 'VERIFY_FAILED') await store.removeDir(staging);
      return { ok: false, error: e.code };
    }
    if (isNoSpace(e)) {
      await store.removeDir(staging);
      return { ok: false, error: 'STORAGE_FULL' };
    }
    return { ok: false, error: 'NETWORK' };
  }

  // Rule 4: one rename, then record. A kill in between is repaired on the next attempt.
  await store.moveDir(staging, finalDir);
  await recordIfValid(deps, target.packId, finalDir);
  // Downloaded again: the background restore may look after it from now on (FR-105).
  await db.runAsync('DELETE FROM pack_deletions WHERE pack_id = ?', target.packId);
  return { ok: true };
}

/** Deletes a downloaded pack and any partial download of it (FR-039), at the learner's request:
 * the only way an installed pack is ever removed (FR-105). Progress tables are never touched:
 * completions, unlocks and attempts stay as they are. */
export async function deleteDownload(db: Db, store: StagingStore, packId: string): Promise<void> {
  const row = await db.getFirstAsync<{ path: string }>(
    'SELECT path FROM packs WHERE pack_id = ?',
    packId,
  );
  // The learner's own delete: the background restore leaves this pack alone until they download
  // it again (FR-105; T296).
  await db.runAsync(
    'INSERT INTO pack_deletions (pack_id, at) VALUES (?, ?) ' +
      'ON CONFLICT (pack_id) DO UPDATE SET at = excluded.at',
    packId,
    new Date().toISOString(),
  );
  await db.runAsync('DELETE FROM packs WHERE pack_id = ?', packId);
  if (row) await store.removeDir(resolvePackDir(store, row.path));
  for (const name of await store.stagingNames()) {
    if (name.startsWith(`${packId}@`)) await store.removeDir(store.stagingDir(name));
  }
}

/** Bytes already in staging for a pack (to show resumable progress and size the space check). */
export async function stagedBytes(store: StagingStore, staging: string): Promise<number> {
  if (!(await store.dirExists(staging))) return 0;
  let n = 0;
  for (const p of await store.listFiles(staging)) n += (await store.fileSize(staging, p)) ?? 0;
  return n;
}

function progressReporter(onProgress: ((r: number, t: number) => void) | undefined, total: number) {
  let received = 0;
  return {
    add(n: number) {
      received += n;
      if (n > 0) onProgress?.(Math.min(received, total), total);
    },
  };
}

/** Fetches the rest of one file into staging with Range requests, resuming from its size. With
 * `expected` unknown (the manifest and its signature), a 416 means the file is complete. */
async function fetchFile(
  deps: ManagerDeps,
  dir: string,
  path: string,
  url: string,
  expected: number | undefined,
  progress: { add(n: number): void },
): Promise<void> {
  const chunk = deps.chunkBytes ?? DEFAULT_CHUNK_BYTES;
  let offset = (await deps.store.fileSize(dir, path)) ?? 0;
  if (offset > 0) progress.add(offset);
  if (expected !== undefined && offset >= expected) return;
  for (;;) {
    const end = offset + chunk - 1;
    let res: RangeResponse;
    try {
      res = await deps.remote.fetchRange(
        url,
        offset,
        expected !== undefined ? Math.min(end, expected - 1) : end,
      );
    } catch {
      throw new Failure('NETWORK');
    }
    if (res.status === 416 && offset > 0) return;
    if (res.status !== 206 || !('bytes' in res)) throw new Failure('NETWORK');
    if (res.bytes.length === 0) throw new Failure('NETWORK');
    await deps.store.appendFile(dir, path, res.bytes);
    offset += res.bytes.length;
    progress.add(res.bytes.length);
    if (offset >= res.total) return;
  }
}

async function readManifest(store: StagingStore, dir: string): Promise<PackManifest | undefined> {
  try {
    const raw: unknown = JSON.parse(new TextDecoder().decode(await store.readFile(dir, MANIFEST)));
    const parsed = packManifestSchema.safeParse(raw);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

async function installedHashes(store: StagingStore, dir: string): Promise<Map<string, string>> {
  const m = await readManifest(store, dir);
  return new Map((m?.files ?? []).map((f) => [f.path, f.sha256]));
}

async function withdrawnIds(db: Db): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ item_id: string }>('SELECT item_id FROM withdrawn_items');
  return new Set(rows.map((r) => r.item_id));
}

async function verifies(deps: ManagerDeps, packId: string, dir: string): Promise<boolean> {
  const r = await readInstalledPack(dir, {
    source: deps.store,
    withdrawnItemIds: await withdrawnIds(deps.db),
    trustedKeys: deps.trustedKeys,
  });
  return r.ok && r.pack.manifest.packId === packId;
}

async function recordIfValid(deps: ManagerDeps, packId: string, dir: string): Promise<boolean> {
  const r = await readInstalledPack(dir, {
    source: deps.store,
    withdrawnItemIds: await withdrawnIds(deps.db),
    trustedKeys: deps.trustedKeys,
  });
  if (!r.ok || r.pack.manifest.packId !== packId) return false;
  let bytes = 0;
  for (const p of await deps.store.listFiles(dir))
    bytes += (await deps.store.fileSize(dir, p)) ?? 0;
  await recordInstalledPack(deps.db, deps.store, {
    packId,
    packVersion: r.pack.manifest.packVersion,
    dir,
    bytes,
    now: deps.now,
  });
  return true;
}
