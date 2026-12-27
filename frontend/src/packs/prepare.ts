// Content preparation at start-up. First, pack locations recorded as full paths become relative
// to the documents folder (T302; path-migration.ts). Then, in dev builds, the dev pack seed (T065)
// is installed the first time; in production `./dev-seed.ts` is an empty module, so that step does
// nothing. The pack manager (T077) adds downloads.
import type { TrustedKey } from '@soro/content-schema';
import type { Db } from '../db/index.ts';
import * as devSeed from './dev-seed.ts';
import { migratePackPaths } from './path-migration.ts';
import type { PackStore } from './store.ts';
import { appTrustedKeys } from './trusted-keys.ts';

export async function prepareContent(
  db: Db,
  store: PackStore,
  trustedKeys: readonly TrustedKey[] = appTrustedKeys(),
): Promise<void> {
  await migratePackPaths(db, store, trustedKeys);
  const seed = devSeed as Partial<typeof devSeed>;
  if (!seed.installDevSeed) return;
  const report = await seed.installDevSeed(db, store, trustedKeys);
  // Developer-facing only (shown in the Metro terminal): a refused seed pack is otherwise silent.
  if (__DEV__ && report.refused.length) console.warn('Dev seed packs refused:', report.refused);
}
