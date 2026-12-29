// A fake Supabase for the review console's end-to-end tests (spec 002 T030): no credentials, no
// network beyond 127.0.0.1. It serves what the console and the commands it calls use, with the
// same rules as the real functions where the tests depend on them:
//
//   Auth      POST /auth/v1/otp, POST /auth/v1/verify (code 123456), GET /auth/v1/user,
//             POST /auth/v1/token (refresh), POST /auth/v1/logout
//   Tables    GET /rest/v1/content_reviewers (the caller's own row), GET /rest/v1/content_items
//             (eq, neq, in and provenance->>key filters)
//   RPCs      content_review_decision (CONFLICT unless in review), content_assign_review,
//             content_submit_drafts, content_record_checks, content_policy_state,
//             problem_reports_list, problem_reports_resolve
//
// Run directly (`tsx fake-backend.ts`), it builds the fixture set into a temporary directory,
// starts on a free port and prints one line: `<url> <fixtures base directory>`.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_LANGUAGE,
  buildConsoleFixtures,
  LANGUAGE,
  type ConsoleFixtures,
  type Row,
} from './build.ts';

export const E2E_CODE = '123456';

const EMPTY_TABLES = new Set(
  ['content_item_faults', 'content_review_events', 'content_event_annotations'].map(
    (t) => `/rest/v1/${t}`,
  ),
);
const languages = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../content/languages',
);
function policyState(languageCode: string) {
  const file = path.join(languages, path.basename(languageCode), 'approval-policy.json');
  if (!existsSync(file)) return [];
  const policy = JSON.parse(readFileSync(file, 'utf8')) as {
    version: number;
    contentTypes: Record<string, { mode: string }>;
  };
  return Object.entries(policy.contentTypes).map(([content_type, { mode }]) => ({
    language_code: languageCode,
    content_type,
    declared_version: policy.version,
    declared_mode: mode,
    effective_mode: mode,
  }));
}

type User = {
  id: string;
  email: string;
  role?: 'admin' | 'reviewer';
  reviewer?: { reviewer_id: string; language_codes: string[] };
};

export const E2E_USERS: User[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'reviewer@example.test',
    role: 'reviewer',
    reviewer: { reviewer_id: 'rev-zz-01', language_codes: [LANGUAGE, BASE_LANGUAGE] },
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'owner@example.test',
    role: 'admin',
    reviewer: { reviewer_id: 'rev-owner', language_codes: [LANGUAGE, BASE_LANGUAGE] },
  },
  { id: '00000000-0000-4000-8000-000000000003', email: 'learner@example.test' },
];

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

function issue(user: User, now = Date.now()) {
  const exp = Math.floor(now / 1000) + 3600;
  const access = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.e2e-${user.id}-${now}`;
  return {
    access_token: access,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: `refresh-${user.id}-${now}`,
    user: userJson(user),
  };
}

const userJson = (u: User) => ({
  id: u.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: u.email,
  app_metadata: u.role ? { role: u.role, provider: 'email' } : { provider: 'email' },
  user_metadata: {},
  created_at: '2026-12-01T00:00:00Z',
});

type Filter = { column: string; op: 'eq' | 'neq' | 'in'; values: string[] };

export function filtersOf(params: URLSearchParams): Filter[] {
  const out: Filter[] = [];
  for (const [key, raw] of params) {
    if (key === 'select' || key === 'order' || key === 'limit') continue;
    const m = /^(eq|neq|in)\.(.*)$/.exec(raw);
    if (!m) continue;
    const op = m[1] as Filter['op'];
    const values = op === 'in' ? m[2]!.replace(/^\(|\)$/g, '').split(',') : [m[2]!];
    out.push({ column: key, op, values: values.map(decodeURIComponent) });
  }
  return out;
}

function valueOf(row: Record<string, unknown>, column: string): string | undefined {
  const json = /^(\w+)->>(\w+)$/.exec(column);
  const v = json ? (row[json[1]!] as Record<string, unknown> | undefined)?.[json[2]!] : row[column];
  return v === undefined || v === null ? undefined : String(v);
}

export const matches = (row: Record<string, unknown>, filters: Filter[]) =>
  filters.every((f) => {
    const v = valueOf(row, f.column);
    if (f.op === 'eq') return v === f.values[0];
    if (f.op === 'neq') return v !== f.values[0];
    return v !== undefined && f.values.includes(v);
  });

export function startFakeBackend(fx: ConsoleFixtures, port = 0) {
  const tokens = new Map<string, User>();
  const rows = fx.rows;
  const reports = fx.reports;
  /** Every RPC call, for tests that check what was recorded. */
  const rpcLog: { name: string; body: unknown; user: string }[] = [];

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers':
        'apikey, authorization, content-type, x-client-info, x-supabase-api-version, x-region, prefer',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const fail = (res: ServerResponse, code: string, status = 400) =>
    send(res, status, { message: code, code });

  async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    try {
      return chunks.length
        ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  const caller = (req: IncomingMessage) =>
    tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'OPTIONS') return send(res, 204, undefined);
      const body = req.method === 'POST' ? await readBody(req) : {};
      const p = url.pathname;

      // Auth (supabase-js email code).
      if (p === '/auth/v1/otp') {
        return E2E_USERS.some((u) => u.email === body.email)
          ? send(res, 200, {})
          : fail(res, 'otp_disabled', 422);
      }
      if (p === '/auth/v1/verify') {
        const user = E2E_USERS.find((u) => u.email === body.email);
        if (!user || body.token !== E2E_CODE) return fail(res, 'otp_expired', 403);
        const s = issue(user);
        tokens.set(s.access_token, user);
        tokens.set(s.refresh_token, user);
        return send(res, 200, s);
      }
      if (p === '/auth/v1/token') {
        const user = tokens.get(String(body.refresh_token ?? ''));
        if (!user) return fail(res, 'refresh_token_not_found', 400);
        const s = issue(user);
        tokens.set(s.access_token, user);
        tokens.set(s.refresh_token, user);
        return send(res, 200, s);
      }
      if (p === '/auth/v1/logout') return send(res, 204, undefined);
      const user = caller(req);
      if (p === '/auth/v1/user') {
        return user ? send(res, 200, userJson(user)) : fail(res, 'bad_jwt', 401);
      }
      if (!user) return fail(res, 'PGRST301', 401);

      // Tables.
      if (p === '/rest/v1/content_reviewers' && req.method === 'GET') {
        const own = url.searchParams.get('user_id') === `eq.${user.id}` && user.reviewer;
        return send(res, 200, own ? [{ ...user.reviewer, active: true }] : []);
      }
      if (p === '/rest/v1/content_items' && req.method === 'GET') {
        const langs = user.role === 'admin' ? undefined : (user.reviewer?.language_codes ?? []);
        const found = rows
          .filter((r) => !langs || langs.includes(r.language_code))
          .filter((r) =>
            matches(r as unknown as Record<string, unknown>, filtersOf(url.searchParams)),
          )
          .sort((a, b) => a.item_id.localeCompare(b.item_id) || b.version - a.version);
        return send(res, 200, found);
      }

      // No fault, decision or note is recorded here: nothing for `soro doctor` to find.
      if (EMPTY_TABLES.has(p) && req.method === 'GET') return send(res, 200, []);

      // RPCs.
      const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(p)?.[1];
      if (rpc && req.method === 'POST') {
        rpcLog.push({ name: rpc, body, user: user.id });
        const isStaff = user.role === 'admin' || user.role === 'reviewer';
        if (!isStaff) return fail(res, 'FORBIDDEN', 403);
        switch (rpc) {
          case 'content_review_decision': {
            const row = rows.find((r) => r.item_id === body.item_id && r.version === body.version);
            if (!row) return fail(res, 'NOT_FOUND');
            if (!user.reviewer?.language_codes.includes(row.language_code))
              return fail(res, 'FORBIDDEN', 403);
            if (row.approval_status !== 'in_review') return fail(res, 'CONFLICT', 409);
            if (body.decision === 'requestChanges' && !body.note) return fail(res, 'VALIDATION');
            row.approval_status = body.decision === 'approve' ? 'approved' : 'changes_requested';
            row.approval = { ...row.approval, status: row.approval_status };
            return send(res, 200, null);
          }
          case 'content_assign_review': {
            if (user.role !== 'admin') return fail(res, 'FORBIDDEN', 403);
            // As 0013_assign_takes.sql: the latest version, and every take waiting for review.
            let n = 0;
            for (const id of (body.item_ids ?? []) as string[]) {
              const versions = rows
                .filter((r) => r.item_id === id)
                .sort((a, b) => b.version - a.version);
              const latest = versions[0];
              if (!latest) return fail(res, 'NOT_FOUND');
              if (!['auto_checked', 'in_review'].includes(latest.approval_status))
                return fail(res, 'CONFLICT', 409);
              for (const r of versions) {
                const take =
                  r === latest ||
                  (latest.provenance.take &&
                    r.provenance.take &&
                    ['auto_checked', 'in_review'].includes(r.approval_status));
                if (!take) continue;
                r.approval_status = 'in_review';
                r.approval = { ...r.approval, status: 'in_review' };
                n++;
              }
            }
            return send(res, 200, n);
          }
          case 'content_submit_drafts':
            if (user.role !== 'admin') return fail(res, 'FORBIDDEN', 403);
            for (const i of (body.items ?? []) as Record<string, unknown>[]) {
              // One item version that exists refuses the whole submission.
              if (rows.some((r) => r.item_id === i.itemId && r.version === i.version))
                return fail(res, 'CONFLICT', 409);
            }
            for (const i of (body.items ?? []) as Record<string, unknown>[]) {
              rows.push({
                item_id: String(i.itemId),
                version: Number(i.version),
                language_code: String(i.languageCode),
                kind: String(i.kind),
                content_type: String(i.contentType ?? i.kind),
                text: (i.text as string | undefined) ?? null,
                media_path: (i.mediaPath as string | undefined) ?? null,
                sha256: (i.sha256 as string | undefined) ?? null,
                bytes: (i.bytes as number | undefined) ?? null,
                approval_status: 'drafted',
                approval: { status: 'drafted', baseline: i.baseline },
                provenance: i.provenance as Row['provenance'],
                withdrawn: false,
              });
            }
            return send(res, 200, null);
          case 'content_record_checks': {
            if (user.role !== 'admin') return fail(res, 'FORBIDDEN', 403);
            // As `soro check` calls it: one item version and its validation result.
            const row = rows.find((r) => r.item_id === body.item_id && r.version === body.version);
            if (!row) return fail(res, 'NOT_FOUND');
            if (row.approval_status !== 'drafted') return fail(res, 'CONFLICT', 409);
            row.approval_status = 'auto_checked';
            row.approval = { ...row.approval, status: 'auto_checked', validation: body.validation };
            return send(res, 200, null);
          }
          case 'content_policy_state':
            // The policy the language's own files declare, published: nothing approved automatically.
            return send(res, 200, policyState(String(body.language_code)));
          case 'problem_reports_list': {
            const q = (body.p ?? {}) as { status?: string; languageCode?: string };
            const open = reports.filter(
              (r) =>
                r.status === (q.status ?? 'open') &&
                (!q.languageCode || r.languageCode === q.languageCode) &&
                (user.role === 'admin' || user.reviewer?.language_codes.includes(r.languageCode)),
            );
            const groups = [...new Set(open.map((r) => r.exerciseId))].sort().map((exerciseId) => {
              const rs = open.filter((r) => r.exerciseId === exerciseId);
              const reasons: Record<string, number> = {};
              for (const r of rs) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
              return {
                exerciseId,
                languageCode: rs[0]!.languageCode,
                courseId: rs[0]!.courseId,
                lessonId: rs[0]!.lessonId,
                answers: rs
                  .filter((r) => r.typedAnswer !== null)
                  .map((r) => ({ typedAnswer: r.typedAnswer, reason: r.reason })),
                reportIds: rs.map((r) => r.reportId).sort(),
                first: rs.map((r) => r.at).sort()[0],
                last: rs
                  .map((r) => r.at)
                  .sort()
                  .at(-1),
                reasons,
                itemIds: [...new Set(rs.flatMap((r) => r.itemIds))],
              };
            });
            return send(res, 200, groups);
          }
          case 'problem_reports_resolve': {
            const ids = (((body.p ?? {}) as { reportIds?: string[] }).reportIds ?? []) as string[];
            for (const r of reports) if (ids.includes(r.reportId)) r.status = 'resolved';
            return send(res, 200, { resolved: ids.length });
          }
          default:
            return fail(res, 'NOT_IMPLEMENTED_IN_FAKE', 501);
        }
      }
      return fail(res, 'NOT_FOUND', 404);
    })().catch(() => send(res, 500, { message: 'FAKE_BACKEND_CRASH' }));
  });

  return new Promise<{
    url: string;
    close: () => Promise<void>;
    rows: Row[];
    rpcLog: typeof rpcLog;
  }>((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const a = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${a.port}`,
        rows,
        rpcLog,
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fx = buildConsoleFixtures();
  const backend = await startFakeBackend(fx);
  process.stdout.write(`${backend.url} ${fx.base}\n`);
}
