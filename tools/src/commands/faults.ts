// System faults (added 2026-12-29; backend 0016_system_faults.sql). An integrity check that fails is
// a fault of the system, not of the content: its item is held back until it is repaired.
//
// faults list      the open faults of a language: which item, which check, what it said.
// faults annotate  marks past decisions made while a fault distorted their checks, with a reason, so
//                  agreement figures leave them out. The decisions themselves are never edited.
//                  Which decisions qualify is not chosen here: it finds those whose own recorded
//                  checks show a fault, and the backend refuses any other.
import { integrityFaults } from '@soro/content-schema';
import { get, post, type FetchFn } from '../lib/backend.ts';
import { UsageError, type Command, type Outcome } from '../lib/command.ts';

type Check = {
  checkId: string;
  verdict: string;
  kind?: string;
  details?: { message: string }[];
};
type EventRow = {
  id: number;
  item_id: string;
  version: number;
  content_type: string;
  human_decision: string;
  at: string;
  validation: { checks: Check[] } | null;
};

const language = (v: unknown) => {
  if (typeof v !== 'string') throw new UsageError('--language is required');
  return v;
};
const done = (data: unknown): Outcome => ({ ok: true, data, errors: [], warnings: [] });

export function faultCommands(fetchFn: FetchFn): Command[] {
  const list: Command = {
    name: 'faults list',
    summary: 'Items held back by a system fault (a failed integrity check), and what is wrong.',
    usage: 'soro faults list --language <code>',
    options: { language: { type: 'string' } },
    async run(values, ctx) {
      const r = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_item_faults?select=item_id,version,checks,reported_at&resolved_at=is.null&language_code=eq.${encodeURIComponent(language(values.language))}&order=reported_at,item_id`,
      );
      if (!r.ok) return r.outcome;
      const rows = r.data as {
        item_id: string;
        version: number;
        checks: Check[];
        reported_at: string;
      }[];
      return done(
        rows.map((x) => ({
          itemId: x.item_id,
          version: x.version,
          reportedAt: x.reported_at,
          checks: x.checks.map((c) => ({
            checkId: c.checkId,
            messages: (c.details ?? []).map((d) => d.message),
          })),
        })),
      );
    },
  };

  const annotate: Command = {
    name: 'faults annotate',
    summary:
      'Mark past decisions whose recorded checks show a system fault, so agreement figures leave them out. Adds a note; never edits a decision.',
    usage: 'soro faults annotate --language <code> --reason <text> [--dry-run]',
    options: {
      language: { type: 'string' },
      reason: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
    async run(values, ctx) {
      const lang = language(values.language);
      const reason = typeof values.reason === 'string' ? values.reason.trim() : '';
      if (!reason) throw new UsageError('--reason is required');
      // PostgREST returns at most 1000 rows at a time.
      const events: EventRow[] = [];
      for (let after = 0; ; after = events.at(-1)!.id) {
        const r = await get(
          fetchFn,
          ctx,
          `/rest/v1/content_review_events?select=id,item_id,version,content_type,human_decision,at,validation,content_items!inner(language_code)&content_items.language_code=eq.${encodeURIComponent(lang)}&agreed=not.is.null&id=gt.${after}&order=id&limit=1000`,
        );
        if (!r.ok) return r.outcome;
        const page = r.data as EventRow[];
        events.push(...page);
        if (page.length < 1000) break;
      }
      const noted = await get(
        fetchFn,
        ctx,
        `/rest/v1/content_event_annotations?select=event_id&language_code=eq.${encodeURIComponent(lang)}`,
      );
      if (!noted.ok) return noted.outcome;
      const has = new Set((noted.data as { event_id: number }[]).map((n) => n.event_id));
      const decisions = events
        .map((e) => ({ e, wrong: integrityFaults(e.validation?.checks ?? []) }))
        .filter(({ e, wrong }) => wrong.length && !has.has(e.id))
        .map(({ e, wrong }) => ({
          eventId: e.id,
          itemId: e.item_id,
          version: e.version,
          contentType: e.content_type,
          decision: e.human_decision,
          at: e.at,
          checkIds: wrong.map((c) => c.checkId),
        }));
      if (values['dry-run'] || !decisions.length) {
        return done({ annotated: 0, alreadyAnnotated: has.size, decisions });
      }
      let annotated = 0;
      for (let i = 0; i < decisions.length; i += 1000) {
        const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_annotate_events', {
          event_ids: decisions.slice(i, i + 1000).map((d) => d.eventId),
          reason,
        });
        if (!r.ok) return r.outcome;
        annotated += Number(r.data);
      }
      return done({ annotated, alreadyAnnotated: has.size, decisions });
    },
  };
  return [list, annotate];
}
