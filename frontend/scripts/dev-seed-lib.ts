// Helpers for build-dev-seed.ts, kept separate so they can be tested without running a build.
export { publicKeyFor } from '@soro/content-schema';

/** Reads packId and packVersion from a pack's hex-encoded manifest.json. */
export function manifestFor(files: Record<string, string>): {
  packId: string;
  packVersion: number;
} {
  const hex = files['manifest.json'];
  if (!hex) throw new Error('pack has no manifest.json');
  const m = JSON.parse(Buffer.from(hex, 'hex').toString('utf8')) as {
    packId?: unknown;
    packVersion?: unknown;
  };
  if (typeof m.packId !== 'string' || typeof m.packVersion !== 'number') {
    throw new Error('manifest.json has no packId or packVersion');
  }
  return { packId: m.packId, packVersion: m.packVersion };
}
