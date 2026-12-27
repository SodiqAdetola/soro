// The content update client (T078; research A7; FR-013, FR-059; contracts/backend-api.md
// `content_updates`). On reconnect it reads the revision feed after
// `content_cursor.last_revision`:
//   - withdrawals go straight into `withdrawn_items`, on any connection (they are a few bytes,
//     and protect learners at once): the runner skips exercises that depend on them (T079);
//   - corrections queue each affected installed pack in `pending_pack_updates`;
// and the cursor advances in the same transaction, so a feed page is applied exactly once.
// `processPendingUpdates` then downloads queued packs through the pack manager, which honours
// Wi-Fi only and fetches only the files whose hash changed (FR-060).
import type { Db } from '../db/index.ts';
import { downloadPack, type ManagerDeps, type PackTarget } from './manager.ts';

export type Revision = {
  revision: number;
  itemId: string;
  action: 'corrected' | 'withdrawn';
  newVersion: number | null;
  affectedPacks: string[];
};

/** content_updates returns at most this many revisions per call (0005_content.sql). */
export const FEED_PAGE_SIZE = 1000;

export type UpdatesDeps = {
  db: Db;
  fetchUpdates: (sinceRevision: number) => Promise<Revision[]>;
  pageSize?: number;
};

export async function applyContentUpdates(
  deps: UpdatesDeps,
): Promise<{ ok: true; withdrawn: string[]; queued: string[] } | { ok: false }> {
  const { db } = deps;
  const pageSize = deps.pageSize ?? FEED_PAGE_SIZE;
  const withdrawn: string[] = [];
  const queued = new Set<string>();
  for (;;) {
    const since =
      (
        await db.getFirstAsync<{ last_revision: number }>(
          'SELECT last_revision FROM content_cursor',
        )
      )?.last_revision ?? 0;
    let page: Revision[];
    try {
      page = await deps.fetchUpdates(since);
    } catch {
      return withdrawn.length || queued.size
        ? { ok: true, withdrawn, queued: [...queued] }
        : { ok: false };
    }
    const fresh = page.filter((r) => r.revision > since).sort((a, b) => a.revision - b.revision);
    if (fresh.length === 0) break;
    const installed = new Set(
      (await db.getAllAsync<{ pack_id: string }>('SELECT pack_id FROM packs')).map(
        (r) => r.pack_id,
      ),
    );
    await db.withTransactionAsync(async () => {
      for (const r of fresh) {
        if (r.action === 'withdrawn') {
          const res = await db.runAsync(
            'INSERT OR IGNORE INTO withdrawn_items (item_id, revision) VALUES (?, ?)',
            r.itemId,
            r.revision,
          );
          if (res.changes > 0) withdrawn.push(r.itemId);
        } else {
          for (const packId of r.affectedPacks) {
            if (!installed.has(packId)) continue;
            await db.runAsync(
              'INSERT INTO pending_pack_updates (pack_id, revision) VALUES (?, ?) ' +
                'ON CONFLICT (pack_id) DO UPDATE SET revision = max(revision, excluded.revision)',
              packId,
              r.revision,
            );
            queued.add(packId);
          }
        }
      }
      await db.runAsync('UPDATE content_cursor SET last_revision = ?', fresh.at(-1)!.revision);
    });
    if (page.length < pageSize) break;
  }
  return { ok: true, withdrawn, queued: [...queued] };
}

export type PendingDeps = {
  manager: ManagerDeps;
  /** The newest released version of an installed pack (from `list_packs`), or null if gone. */
  latestTarget: (packId: string) => Promise<PackTarget | null>;
};

/** Downloads queued corrections the connection allows. Anything not yet possible stays queued. */
export async function processPendingUpdates(
  deps: PendingDeps,
): Promise<{ updated: string[]; waiting: string[] }> {
  const { db } = deps.manager;
  const rows = await db.getAllAsync<{ pack_id: string }>(
    'SELECT p.pack_id FROM pending_pack_updates p ORDER BY p.pack_id',
  );
  const updated: string[] = [];
  const waiting: string[] = [];
  for (const { pack_id } of rows) {
    const installed = await db.getFirstAsync<{ pack_id: string }>(
      'SELECT pack_id FROM packs WHERE pack_id = ?',
      pack_id,
    );
    const target = installed ? await deps.latestTarget(pack_id).catch(() => undefined) : null;
    if (target === undefined) {
      waiting.push(pack_id);
      continue;
    }
    if (target === null) {
      await db.runAsync('DELETE FROM pending_pack_updates WHERE pack_id = ?', pack_id);
      continue;
    }
    const r = await downloadPack(deps.manager, target);
    if (r.ok) {
      await db.runAsync('DELETE FROM pending_pack_updates WHERE pack_id = ?', pack_id);
      updated.push(pack_id);
    } else {
      waiting.push(pack_id);
    }
  }
  return { updated, waiting };
}
