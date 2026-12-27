// A stateful fake backend for parity tests over content items: `content_items` reads with the
// PostgREST filters the commands use, and `content_review_decision` with the real function's
// rules (CONFLICT unless in review). Made fresh per side by `parity({ freshBackend })`.
import type { Row } from '../fixtures/console/build.ts';
import { filtersOf, matches } from '../fixtures/console/fake-backend.ts';
import type { Call } from '../helpers/fake-backend.ts';

export function contentBackend(seed: () => Row[], opts: { conflictOn?: string } = {}) {
  return () => {
    const rows = seed();
    return (call: Call): { status?: number; body: unknown } => {
      const url = new URL(call.url);
      if (url.pathname === '/rest/v1/content_items' && call.method === 'GET') {
        const found = rows
          .filter((r) =>
            matches(r as unknown as Record<string, unknown>, filtersOf(url.searchParams)),
          )
          .sort((a, b) => a.item_id.localeCompare(b.item_id) || b.version - a.version);
        const limit = Number(url.searchParams.get('limit') ?? Infinity);
        return { body: found.slice(0, limit) };
      }
      if (url.pathname === '/rest/v1/rpc/content_review_decision') {
        const b = call.body as { item_id: string; version: number; decision: string };
        const row = rows.find((r) => r.item_id === b.item_id && r.version === b.version);
        if (!row) return { status: 400, body: { message: 'NOT_FOUND' } };
        // A part decided elsewhere first (another window, the CLI or another reviewer).
        if (b.item_id === opts.conflictOn || row.approval_status !== 'in_review') {
          return { status: 409, body: { message: 'CONFLICT' } };
        }
        row.approval_status = b.decision === 'approve' ? 'approved' : 'changes_requested';
        return { body: null };
      }
      return { status: 404, body: { message: 'NOT_FOUND' } };
    };
  };
}
