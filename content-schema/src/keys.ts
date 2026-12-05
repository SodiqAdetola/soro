// Release signing keys (docs/dev/content-signing.md; R-16). The trusted list lives in
// content/keys/release-keys.json.
import { z } from 'zod';

const hex32 = z.string().regex(/^[0-9a-f]{64}$/, { message: 'publicKeyHex' });

export const releaseKeySchema = z.strictObject({
  keyId: z.string().min(1),
  publicKey: hex32,
  status: z.enum(['active', 'retired', 'revoked']),
  addedAt: z.iso.date(),
});

export const releaseKeysSchema = z
  .strictObject({ keys: z.array(releaseKeySchema) })
  .refine((k) => new Set(k.keys.map((x) => x.keyId)).size === k.keys.length, {
    message: 'duplicateKeyId',
    path: ['keys'],
  });

export type ReleaseKeys = z.infer<typeof releaseKeysSchema>;
export type TrustedKey = { keyId: string; publicKey: string };
