// Reads an installed lesson pack (T047; contracts/lesson-pack.md "Rules the device enforces").
// Every read goes through verifyPack: a pack that fails signature, hash or approval checks is
// refused, and nothing from it is shown. Exercises that depend on withdrawn items are reported
// so the session can skip them (FR-013).
import {
  verifyPack,
  type PackError,
  type TrustedKey,
  type VerifiedPack,
} from '@soro/content-schema';
import { TRUSTED_KEYS } from './trusted-keys.ts';

/** Lists and reads the files of a pack directory. Paths are relative and use `/`. */
export interface PackFileSource {
  listFiles(dir: string): Promise<string[]>;
  readFile(dir: string, relativePath: string): Promise<Uint8Array>;
}

export type ReadPackResult =
  { ok: true; pack: VerifiedPack } | { ok: false; error: PackError | { code: 'PACK_UNREADABLE' } };

export type ReadPackOptions = {
  source: PackFileSource;
  withdrawnItemIds: ReadonlySet<string>;
  trustedKeys?: readonly TrustedKey[];
};

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export async function readInstalledPack(
  dir: string,
  opts: ReadPackOptions,
): Promise<ReadPackResult> {
  let files: Map<string, Uint8Array>;
  try {
    const paths = await opts.source.listFiles(dir);
    files = new Map(
      await Promise.all(paths.map(async (p) => [p, await opts.source.readFile(dir, p)] as const)),
    );
  } catch {
    return { ok: false, error: { code: 'PACK_UNREADABLE' } };
  }
  const manifestBytes = files.get('manifest.json');
  const sigBytes = files.get('manifest.sig');
  if (!manifestBytes || !sigBytes) return { ok: false, error: { code: 'MANIFEST_INVALID' } };
  let manifest: unknown;
  try {
    manifest = JSON.parse(decode(manifestBytes));
  } catch {
    return { ok: false, error: { code: 'MANIFEST_INVALID' } };
  }
  const result = verifyPack(
    manifest,
    decode(sigBytes),
    files,
    opts.trustedKeys ?? TRUSTED_KEYS,
    opts.withdrawnItemIds,
  );
  return result.ok ? { ok: true, pack: result.value } : { ok: false, error: result.error };
}
