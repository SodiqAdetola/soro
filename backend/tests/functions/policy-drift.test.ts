// T188 (TDD): the policy-drift Edge Function (contracts/language-bundle.md "Publishing and drift
// detection"). A recorded GitHub fixture server on 127.0.0.1 stands in for raw.githubusercontent.com
// and the Issues API, and the drift store talks to the local Postgres (CI starts only Postgres)
// inside a transaction that is always rolled back. No live network.
import { assert, assertEquals } from '@std/assert';
import postgres from 'postgres';
import {
  createPolicyDrift,
  type DriftStore,
  type PolicyRow,
  type ChangeRow,
} from '../../supabase/functions/policy-drift/handler.ts';

const DB_URL =
  Deno.env.get('SORO_TEST_DB_URL') ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const REPO = 'owner/soro';
const TOKEN = 'issues-only-token';

type Issue = {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
};

/** A fake GitHub: raw files of `main`, and the Issues API. Records every request. */
function fakeGitHub(files: Record<string, unknown>) {
  const issues: Issue[] = [];
  const requests: { method: string; path: string; auth: string | null }[] = [];
  let failRaw = false;
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, async (req) => {
    const url = new URL(req.url);
    requests.push({
      method: req.method,
      path: url.pathname,
      auth: req.headers.get('authorization'),
    });
    if (url.pathname.startsWith('/raw/')) {
      if (failRaw) return new Response('down', { status: 503 });
      const key = url.pathname.slice('/raw/'.length);
      return key in files ? Response.json(files[key]) : new Response('not found', { status: 404 });
    }
    if (req.headers.get('authorization') !== `Bearer ${TOKEN}`) {
      return new Response('unauthorised', { status: 401 });
    }
    const base = `/api/repos/${REPO}/issues`;
    if (url.pathname === base && req.method === 'GET') {
      const label = url.searchParams.get('labels');
      return Response.json(issues.filter((i) => i.state === 'open' && i.labels.includes(label!)));
    }
    if (url.pathname === base && req.method === 'POST') {
      const b = await req.json();
      const issue = {
        number: issues.length + 1,
        title: b.title,
        body: b.body,
        state: 'open' as const,
        labels: b.labels,
      };
      issues.push(issue);
      return Response.json(issue, { status: 201 });
    }
    const m = url.pathname.match(new RegExp(`^${base}/(\\d+)$`));
    if (m && req.method === 'PATCH') {
      const issue = issues.find((i) => i.number === Number(m[1]))!;
      Object.assign(issue, await req.json());
      return Response.json(issue);
    }
    return new Response('unexpected', { status: 400 });
  });
  const origin = `http://127.0.0.1:${server.addr.port}`;
  return {
    issues,
    requests,
    files,
    setFailRaw: (v: boolean) => (failRaw = v),
    rawBase: `${origin}/raw`,
    apiBase: `${origin}/api`,
    close: () => server.shutdown(),
  };
}

/** A drift store over the real tables, in one transaction. */
function pgStore(tx: postgres.TransactionSql): DriftStore {
  return {
    async policyState() {
      return (await tx`select language_code, content_type, declared_version, declared_mode,
        effective_mode from public.approval_policy_state`) as unknown as PolicyRow[];
    },
    async unsyncedChanges() {
      return (await tx`select id, language_code, content_type, reason from public.approval_policy_changes
        where not synced_to_bundle`) as unknown as ChangeRow[];
    },
    async markSynced(ids) {
      if (ids.length)
        await tx`update public.approval_policy_changes set synced_to_bundle = true where id = any(${ids})`;
    },
    async failures() {
      const r = await tx`select consecutive_failures from public.policy_drift_status where id = 1`;
      return (r[0]?.consecutive_failures as number | undefined) ?? 0;
    },
    async setFailures(n) {
      await tx`insert into public.policy_drift_status (id, consecutive_failures) values (1, ${n})
        on conflict (id) do update set consecutive_failures = excluded.consecutive_failures, last_run_at = now()`;
    },
  };
}

const policy = (version: number, word: string) => ({
  languageCode: 'xx',
  policyId: 'xx.approval',
  version,
  contentTypes: { text: { mode: 'shadow' }, 'text.word': { mode: word } },
});
const log = (ids: string[]) => ids.map((changeId) => ({ changeId }));
const main = (version: number, word: string, ids: string[]) => ({
  'content/languages/xx/approval-policy.json': policy(version, word),
  'content/languages/xx/policy-changelog.json': log(ids),
});

async function withDb(fn: (tx: postgres.TransactionSql) => Promise<void>) {
  const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
  try {
    await sql
      .begin(async (tx) => {
        await fn(tx);
        throw new Error('rollback');
      })
      .catch((e) => {
        if ((e as Error).message !== 'rollback') throw e;
      });
  } finally {
    await sql.end();
  }
}

async function seed(
  tx: postgres.TransactionSql,
  wordEffective: string,
  changes: { id: string; reason: string; synced?: boolean }[],
) {
  await tx`insert into public.approval_policy_state (language_code, content_type, policy_id,
    declared_version, declared_mode, effective_mode, threshold, audit_rate, bar) values
    ('xx', 'text', 'xx.approval', 2, 'shadow', 'shadow', 0.9, null, '{}'),
    ('xx', 'text.word', 'xx.approval', 2, 'auto_with_audit', ${wordEffective}, 0.9, 0.2, '{}')`;
  for (const c of changes) {
    await tx`insert into public.approval_policy_changes (id, language_code, content_type,
      policy_version, from_mode, to_mode, reason, synced_to_bundle)
      values (${c.id}, 'xx', 'text.word', 2, 'auto_with_audit', 'shadow', ${c.reason}, ${c.synced ?? false})`;
  }
}

const run = (gh: ReturnType<typeof fakeGitHub>, store: DriftStore) =>
  createPolicyDrift({
    store,
    fetch,
    rawBase: gh.rawBase,
    apiBase: gh.apiBase,
    repo: REPO,
    token: TOKEN,
  })();

const titles = (gh: ReturnType<typeof fakeGitHub>) =>
  gh.issues
    .filter((i) => i.state === 'open')
    .map((i) => i.title)
    .sort();

Deno.test('no drift: nothing opened', async () => {
  const gh = fakeGitHub(main(2, 'auto_with_audit', ['c1', 'c2']));
  try {
    await withDb(async (tx) => {
      await seed(tx, 'auto_with_audit', [{ id: 'c1', reason: 'created', synced: true }]);
      const r = await run(gh, pgStore(tx));
      assertEquals(r.findings, []);
      assertEquals(gh.issues, []);
    });
  } finally {
    await gh.close();
  }
});

Deno.test(
  'an unsynced autoRevert is a finding; it is marked synced once it is on main',
  async () => {
    const gh = fakeGitHub(main(2, 'auto_with_audit', ['c1']));
    try {
      await withDb(async (tx) => {
        await seed(tx, 'shadow', [{ id: 'revert-1', reason: 'autoRevert' }]);
        const store = pgStore(tx);
        const r1 = await run(gh, store);
        assertEquals(
          r1.findings.map((f) => f.key),
          ['autoRevert:revert-1'],
        );
        assertEquals(titles(gh), ['[policy-drift] autoRevert:revert-1']);
        // A second run updates the same issue instead of opening another.
        await run(gh, store);
        assertEquals(gh.issues.length, 1);
        // `soro policy sync` lands on main: the entry is marked synced and the issue closed.
        gh.files['content/languages/xx/approval-policy.json'] = { ...policy(3, 'shadow') };
        gh.files['content/languages/xx/policy-changelog.json'] = log(['c1', 'revert-1']);
        await tx`update public.approval_policy_state set declared_version = 3, declared_mode = 'shadow'
        where content_type = 'text.word'`;
        await tx`update public.approval_policy_state set declared_version = 3 where content_type = 'text'`;
        const r3 = await run(gh, store);
        assertEquals(r3.findings, []);
        assertEquals(titles(gh), []);
        const synced =
          await tx`select synced_to_bundle from public.approval_policy_changes where id = 'revert-1'`;
        assertEquals(synced[0]!.synced_to_bundle, true);
      });
    } finally {
      await gh.close();
    }
  },
);

Deno.test('an unpublished version on main, and a published version missing from main', async () => {
  const gh = fakeGitHub(main(3, 'auto_with_audit', ['c1']));
  try {
    await withDb(async (tx) => {
      await seed(tx, 'auto_with_audit', []);
      assertEquals(
        (await run(gh, pgStore(tx))).findings.map((f) => f.key),
        ['unpublished:xx@3'],
      );
      gh.files['content/languages/xx/approval-policy.json'] = policy(1, 'auto_with_audit');
      const r = await run(gh, pgStore(tx));
      assertEquals(
        r.findings.map((f) => f.key),
        ['missing-on-main:xx@2'],
      );
      assertEquals(titles(gh), ['[policy-drift] missing-on-main:xx@2']);
    });
  } finally {
    await gh.close();
  }
});

Deno.test('an unexplained effective/declared mismatch is the highest severity', async () => {
  const gh = fakeGitHub(main(2, 'auto_with_audit', ['c1']));
  try {
    await withDb(async (tx) => {
      // Effective shadow with no reversion to explain it.
      await seed(tx, 'shadow', []);
      const r = await run(gh, pgStore(tx));
      assertEquals(
        r.findings.map((f) => [f.key, f.severity]),
        [['mismatch:xx:text.word', 'critical']],
      );
      assert(gh.issues[0]!.body.includes('critical'));
    });
  } finally {
    await gh.close();
  }
});

Deno.test(
  'three fetch failures in a row open an issue; a good fetch resets the count',
  async () => {
    const gh = fakeGitHub(main(2, 'auto_with_audit', ['c1']));
    try {
      await withDb(async (tx) => {
        await seed(tx, 'auto_with_audit', []);
        const store = pgStore(tx);
        gh.setFailRaw(true);
        await run(gh, store);
        await run(gh, store);
        assertEquals(gh.issues, []);
        await run(gh, store);
        assertEquals(titles(gh), ['[policy-drift] fetch-failures']);
        gh.setFailRaw(false);
        await run(gh, store);
        assertEquals(titles(gh), []);
        assertEquals(await store.failures(), 0);
      });
    } finally {
      await gh.close();
    }
  },
);

Deno.test(
  'its only credential is the Issues token, and it never writes repository contents',
  async () => {
    const gh = fakeGitHub(main(3, 'auto_with_audit', ['c1']));
    try {
      await withDb(async (tx) => {
        await seed(tx, 'shadow', [{ id: 'revert-9', reason: 'autoRevert' }]);
        await run(gh, pgStore(tx));
      });
      for (const r of gh.requests) {
        if (r.path.startsWith('/raw/'))
          assertEquals(r.auth, null, 'main is read without credentials');
        else {
          assert(r.path.startsWith(`/api/repos/${REPO}/issues`), `only the Issues API: ${r.path}`);
          assertEquals(r.auth, `Bearer ${TOKEN}`);
        }
        assert(!r.path.includes('/contents'), 'never the contents API');
      }
    } finally {
      await gh.close();
    }
  },
);
