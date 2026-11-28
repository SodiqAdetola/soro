// `soro content verify` (contracts/tools-cli.md; T034). Re-checks every built pack: signature,
// hashes, approval status and size. CI runs it and blocks on failure.
//
// The contract also lists `content_audit`; checking approval against the backend audit trail is
// added once that function exists (T128). Until then approval is checked from the signed packs.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  PACK_MAX_BYTES,
  PACK_WARN_BYTES,
  trustedKeysFrom,
  verifyPack,
  type TrustedKey,
} from '@soro/content-schema';
import { UsageError, type Command, type Context, type Outcome } from '../lib/command.ts';
import type { Issue } from '../lib/issues.ts';
import { readPackDir } from '../lib/pack-files.ts';
import { contentRoot, packsOutDir, readReleaseKeys } from '../lib/paths.ts';
import { devTrustedKey } from '../lib/signing-key.ts';

export type VerifyOptions = {
  packsDir: string;
  trustedKeys: TrustedKey[];
  revokedKeyIds: string[];
};

export function verifyPacks(opts: VerifyOptions): Outcome {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const verified: { packId: string; packVersion: number; totalBytes: number }[] = [];

  const dirs = existsSync(opts.packsDir)
    ? readdirSync(opts.packsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];
  for (const name of dirs) {
    if (name.startsWith('.staging-')) {
      warnings.push({ code: 'STAGING_LEFTOVER', path: name });
      continue;
    }
    const dir = path.join(opts.packsDir, name);
    const err = (code: string, extra: Partial<Issue> = {}) =>
      errors.push({ code, path: name, ...extra });
    let manifest: {
      packId?: unknown;
      packVersion?: unknown;
      releaseKeyId?: unknown;
      totalBytes?: unknown;
    };
    let sig: string;
    try {
      manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      sig = readFileSync(path.join(dir, 'manifest.sig'), 'utf8');
    } catch {
      err('MANIFEST_INVALID', {
        message: 'manifest.json or manifest.sig is missing or unreadable',
      });
      continue;
    }
    if (
      typeof manifest.releaseKeyId === 'string' &&
      opts.revokedKeyIds.includes(manifest.releaseKeyId)
    ) {
      err('KEY_REVOKED', { message: manifest.releaseKeyId });
      continue;
    }
    const result = verifyPack(manifest, sig, readPackDir(dir), opts.trustedKeys, new Set());
    if (!result.ok) {
      err(result.error.code, {
        ...(result.error.itemId ? { itemId: result.error.itemId } : {}),
        ...(result.error.path ? { message: result.error.path } : {}),
      });
      continue;
    }
    const m = result.value.manifest;
    if (name !== `${m.packId}@${m.packVersion}`) err('PACK_DIR_MISMATCH', { packId: m.packId });
    if (m.totalBytes > PACK_MAX_BYTES) err('PACK_TOO_LARGE', { packId: m.packId });
    else if (m.totalBytes > PACK_WARN_BYTES)
      warnings.push({ code: 'PACK_LARGE', path: name, packId: m.packId });
    verified.push({ packId: m.packId, packVersion: m.packVersion, totalBytes: m.totalBytes });
  }
  if (!dirs.length) errors.push({ code: 'NO_PACKS', path: opts.packsDir });
  return { ok: errors.length === 0, data: { verified }, errors, warnings };
}

export function trustedKeysForEnv(root: string, env: 'dev' | 'prod', ctx: Context) {
  const releaseKeys = readReleaseKeys(root);
  const trusted = trustedKeysFrom(releaseKeys);
  if (env === 'dev') {
    const dev = devTrustedKey(ctx);
    if (dev) trusted.push(dev);
  }
  const revoked = releaseKeys.keys.filter((k) => k.status === 'revoked').map((k) => k.keyId);
  return { trusted, revoked };
}

export const contentVerifyCommand: Command = {
  name: 'content verify',
  summary: 'Re-check every built pack: signature, hashes, approval and size.',
  usage: 'soro content verify [--env dev|prod] [--packs <dir>] [--content <dir>]',
  options: {
    env: { type: 'string', default: 'prod' },
    packs: { type: 'string' },
    content: { type: 'string' },
  },
  async run(values, ctx) {
    const env = values.env;
    if (env !== 'dev' && env !== 'prod') throw new UsageError('--env must be dev or prod');
    const { trusted, revoked } = trustedKeysForEnv(contentRoot(values, ctx), env, ctx);
    const packsDir =
      typeof values.packs === 'string' ? path.resolve(values.packs) : packsOutDir({}, ctx, env);
    return verifyPacks({ packsDir, trustedKeys: trusted, revokedKeyIds: revoked });
  },
};
