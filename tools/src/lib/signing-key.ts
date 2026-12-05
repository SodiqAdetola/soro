// Where `soro pack build` gets its signing key (docs/dev/content-signing.md).
// - prod: SORO_RELEASE_SIGNING_KEY and SORO_RELEASE_KEY_ID, set only in the `content-release`
//   GitHub environment. Never read from a file.
// - dev: a local dev key, outside the repository (default ~/.config/soro/dev-signing-key.json,
//   or SORO_DEV_KEY_FILE). It is created on first use and trusted only in dev builds.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generateSecretKey, publicKeyFor, type TrustedKey } from '@soro/content-schema';
import type { Context } from './command.ts';

export const DEV_KEY_ID = 'dev-local';

export type SigningKey = { keyId: string; secretKey: string };

export const devKeyFile = (ctx: Context) =>
  ctx.env.SORO_DEV_KEY_FILE ?? path.join(ctx.homeDir, '.config/soro/dev-signing-key.json');

export function releaseSigningKey(ctx: Context): SigningKey | undefined {
  const secretKey = ctx.env.SORO_RELEASE_SIGNING_KEY;
  const keyId = ctx.env.SORO_RELEASE_KEY_ID;
  return secretKey && keyId ? { keyId, secretKey: secretKey.trim() } : undefined;
}

export function devSigningKey(ctx: Context, create: boolean): SigningKey | undefined {
  const file = devKeyFile(ctx);
  if (!existsSync(file)) {
    if (!create) return undefined;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ keyId: DEV_KEY_ID, secretKey: generateSecretKey() }) + '\n',
      { mode: 0o600 },
    );
    chmodSync(file, 0o600);
  }
  const key = JSON.parse(readFileSync(file, 'utf8')) as SigningKey;
  return { keyId: key.keyId, secretKey: key.secretKey };
}

export function devTrustedKey(ctx: Context): TrustedKey | undefined {
  const key = devSigningKey(ctx, false);
  return key ? { keyId: key.keyId, publicKey: publicKeyFor(key.secretKey) } : undefined;
}
