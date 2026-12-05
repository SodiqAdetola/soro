// `soro support open` and `soro support recover` (contracts/tools-cli.md; T100; FR-043, US5
// scenario 8). Support-led account recovery, run by an admin with their own session:
//   open     records a learner's recovery request (`support_recovery_open`) and prints its ID;
//   recover  once support has verified, outside the app, that the learner owns the account,
//            moves the account to the learner's new email (`support-recover` Edge Function).
// The account keeps its ID, so its progress stays with it. Configuration, from the environment:
//   SORO_BACKEND_URL, SORO_BACKEND_PUBLISHABLE_KEY  the project (public values);
//   SORO_ADMIN_ACCESS_TOKEN                         the admin's own access token (never stored).
import { post, type FetchFn } from '../lib/backend.ts';
import { UsageError, type Command } from '../lib/command.ts';

export { FUNCTION_REGION, type FetchFn } from '../lib/backend.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const required = (values: Record<string, unknown>, name: string, test: RegExp): string => {
  const v = values[name];
  if (typeof v !== 'string' || !test.test(v.trim())) throw new UsageError(`--${name} is required`);
  return v.trim();
};

export function supportOpenCommand(fetchFn: FetchFn = (u, i) => fetch(u, i)): Command {
  return {
    name: 'support open',
    summary: 'Record a learner’s account recovery request and print its ID.',
    usage: 'soro support open --email <claimed address> [--notes <text>]',
    options: { email: { type: 'string' }, notes: { type: 'string' } },
    async run(values, ctx) {
      const email = required(values, 'email', EMAIL).toLowerCase();
      const notes = typeof values.notes === 'string' ? values.notes : null;
      const r = await post(fetchFn, ctx, '/rest/v1/rpc/support_recovery_open', {
        claimed_email: email,
        notes,
      });
      if (!r.ok) return r.outcome;
      return { ok: true, data: { requestId: r.data }, errors: [], warnings: [] };
    },
  };
}

export function supportRecoverCommand(fetchFn: FetchFn = (u, i) => fetch(u, i)): Command {
  return {
    name: 'support recover',
    summary: 'Move a verified learner’s account to their new email (support-led recovery).',
    usage: 'soro support recover --request <id> --identity <account id> --email <new address>',
    options: {
      request: { type: 'string' },
      identity: { type: 'string' },
      email: { type: 'string' },
    },
    async run(values, ctx) {
      const body = {
        requestId: required(values, 'request', UUID),
        verifiedIdentityId: required(values, 'identity', UUID),
        newEmail: required(values, 'email', EMAIL).toLowerCase(),
      };
      const r = await post(fetchFn, ctx, '/functions/v1/support-recover', body);
      if (!r.ok) return r.outcome;
      return {
        ok: true,
        data: { requestId: body.requestId, identityId: body.verifiedIdentityId },
        errors: [],
        warnings: [],
      };
    },
  };
}
