// Content preparation at start-up. In dev builds this installs the dev pack seed (T065) the
// first time; in production `./dev-seed.ts` is an empty module, so this does nothing. The pack
// manager (T077) adds downloads.
import type { Db } from '../db/index.ts';
import * as devSeed from './dev-seed.ts';
import type { PackStore } from './store.ts';
import { appTrustedKeys } from './trusted-keys.ts';

export async function prepareContent(db: Db, store: PackStore): Promise<void> {
  const seed = devSeed as Partial<typeof devSeed>;
  if (!seed.installDevSeed) return;
  const report = await seed.installDevSeed(db, store, appTrustedKeys());
  // Developer-facing only (shown in the Metro terminal): a refused seed pack is otherwise silent.
  if (__DEV__ && report.refused.length) console.warn('Dev seed packs refused:', report.refused);
}
