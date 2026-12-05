// `soro content correct` and `soro content withdraw` (T132; contracts/tools-cli.md; FR-013).
//
// correct   creates version v+1 of an approved (or changes-requested) item in `drafted`, with
//           the new text and its provenance; it is validated and approved again under the policy
//           in force, and the earlier version stays in packs until then (`content_correct`).
// withdraw  withdraws every version of an item and appends a `withdrawn` revision, so devices
//           stop presenting it (`content_withdraw`).
// Both record a reason.
import { provenanceSchema } from '@soro/content-schema';
import { post, type FetchFn } from '../lib/backend.ts';
import { UsageError, type Command, type Outcome } from '../lib/command.ts';

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

const itemId = (v: unknown) => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v)) {
    throw new UsageError('--item is required');
  }
  return v;
};
const reason = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) throw new UsageError('--reason is required');
  return v.trim();
};

export function contentLifecycleCommands(fetchFn: FetchFn, now = () => new Date()): Command[] {
  const correct: Command = {
    name: 'content correct',
    summary: 'Correct an item after release: a new version, validated and approved again.',
    usage: 'soro content correct --item <id> --text <new text> --author <id> --reason <text>',
    options: {
      item: { type: 'string' },
      text: { type: 'string' },
      author: { type: 'string' },
      reason: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      const id = itemId(values.item);
      const why = reason(values.reason);
      if (typeof values.text !== 'string' || !values.text.trim()) {
        throw new UsageError('--text is required');
      }
      if (typeof values.author !== 'string' || !values.author.trim()) {
        throw new UsageError('--author is required (a pseudonymous ID, never a name)');
      }
      // A human correction; the text is stored as NFC (Principle II).
      const provenance = provenanceSchema.parse({
        origin: 'humanAuthored',
        author: values.author.trim(),
        createdAt: iso(now()),
      });
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_correct', {
        item_id: id,
        new_text: values.text.trim().normalize('NFC'),
        reason: why,
        provenance,
      });
      if (!r.ok) return r.outcome;
      return { ok: true, data: { itemId: id, newVersion: r.data }, errors: [], warnings: [] };
    },
  };

  const withdraw: Command = {
    name: 'content withdraw',
    summary: 'Withdraw an item after release; devices stop presenting it.',
    usage: 'soro content withdraw --item <id> --reason <text>',
    options: { item: { type: 'string' }, reason: { type: 'string' } },
    async run(values, ctx): Promise<Outcome> {
      const id = itemId(values.item);
      const why = reason(values.reason);
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/content_withdraw', {
        item_id: id,
        reason: why,
      });
      if (!r.ok) return r.outcome;
      return { ok: true, data: { itemId: id, withdrawn: true }, errors: [], warnings: [] };
    },
  };

  return [correct, withdraw];
}
