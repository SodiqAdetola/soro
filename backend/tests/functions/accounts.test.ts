// T086: the account Edge Functions (contracts/backend-api.md "Identity and accounts"; FR-043,
// FR-045, FR-048, FR-049) and the SQL they call (0006_identity.sql).
//
// Handlers are tested with fake dependencies. `merge_identity` and `delete_identity` are also run
// against the local Postgres (like sync-parity.test.ts), inside a transaction that is always
// rolled back, and the merge is compared with the engine's.
import { assert, assertEquals } from '@std/assert';
import fc from 'fast-check';
import postgres from 'postgres';
import { HLC_ZERO, hlcNow } from '@soro/engine/sync/hlc.ts';
import { applyOps, EMPTY_PROGRESS, type SyncOp } from '@soro/engine/sync/merge.ts';
import {
  createDeleteIdentity,
  type DeleteIdentityDeps,
} from '../../supabase/functions/delete-identity/handler.ts';
import {
  createMergeAnonymous,
  type MergeAnonymousDeps,
} from '../../supabase/functions/merge-anonymous/handler.ts';
import {
  createSupportRecover,
  type SupportRecoverDeps,
} from '../../supabase/functions/support-recover/handler.ts';
import {
  createWebDeletion,
  type WebDeletionDeps,
} from '../../supabase/functions/web-deletion/handler.ts';
import { post } from './_jwt.ts';

const DB_URL =
  Deno.env.get('SORO_TEST_DB_URL') ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const TARGET = '22222222-2222-4222-8222-222222222222';
const ANON = '33333333-3333-4333-8333-333333333333';
const ADMIN = '44444444-4444-4444-8444-444444444444';

const op = (n: number, body: Record<string, unknown>, wall = n, dev = 'dev-a'): SyncOp =>
  ({
    opId: `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`,
    hlc: hlcNow(HLC_ZERO, wall, dev),
    deviceId: dev,
    ...body,
  }) as SyncOp;

// merge-anonymous ---------------------------------------------------------------------------

function mergeDeps(over: Partial<MergeAnonymousDeps> = {}) {
  const merged: { anon: string; target: string; ops: unknown[] }[] = [];
  const deps: MergeAnonymousDeps = {
    userFromToken: async (t) => (t === 'anon-token' ? { id: ANON, isAnonymous: true } : null),
    merge: async (anon, target, ops) => {
      merged.push({ anon, target, ops });
    },
    ...over,
  };
  return { deps, merged };
}
const mergeReq = (body: unknown, claims: Record<string, unknown> | null) =>
  post('http://localhost/merge-anonymous', body, claims);

Deno.test('merge-anonymous merges the proven anonymous identity into the caller', async () => {
  const { deps, merged } = mergeDeps();
  const ops = [op(1, { kind: 'completeLesson', lessonId: 'l1' })];
  const res = await createMergeAnonymous(deps)(
    mergeReq({ anonymousAccessToken: 'anon-token', ops }, { sub: TARGET, is_anonymous: false }),
  );
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { merged: true });
  assertEquals(merged, [{ anon: ANON, target: TARGET, ops }]);
});

Deno.test('merge-anonymous refuses without proof of the anonymous identity', async () => {
  for (const [body, claims] of [
    // the proof does not verify
    [
      { anonymousAccessToken: 'stolen', ops: [] },
      { sub: TARGET, is_anonymous: false },
    ],
    // the caller is itself anonymous: there is no account to merge into
    [
      { anonymousAccessToken: 'anon-token', ops: [] },
      { sub: TARGET, is_anonymous: true },
    ],
    // no caller
    [{ anonymousAccessToken: 'anon-token', ops: [] }, null],
  ] as const) {
    const { deps, merged } = mergeDeps();
    const res = await createMergeAnonymous(deps)(mergeReq(body, claims));
    assert([401, 403].includes(res.status), String(res.status));
    assertEquals((await res.json()).error.code, 'FORBIDDEN');
    assertEquals(merged.length, 0);
  }
});

Deno.test('merge-anonymous refuses a proof for a permanent account or for itself', async () => {
  for (const user of [
    { id: ANON, isAnonymous: false },
    { id: TARGET, isAnonymous: true },
  ]) {
    const { deps, merged } = mergeDeps({ userFromToken: async () => user });
    const res = await createMergeAnonymous(deps)(
      mergeReq({ anonymousAccessToken: 'x', ops: [] }, { sub: TARGET, is_anonymous: false }),
    );
    assertEquals(res.status, 403);
    assertEquals(merged.length, 0);
  }
});

Deno.test('merge-anonymous validates its input', async () => {
  for (const body of [
    {},
    { anonymousAccessToken: 'anon-token' },
    { anonymousAccessToken: 'anon-token', ops: 'x' },
    { anonymousAccessToken: 'anon-token', ops: Array.from({ length: 501 }, () => ({})) },
    { anonymousAccessToken: 'anon-token', ops: [], extra: 1 },
  ]) {
    const { deps, merged } = mergeDeps();
    const res = await createMergeAnonymous(deps)(
      mergeReq(body, { sub: TARGET, is_anonymous: false }),
    );
    assertEquals(res.status, 400, JSON.stringify(body));
    assertEquals(merged.length, 0);
  }
});

// delete-identity --------------------------------------------------------------------------

Deno.test(
  'delete-identity deletes the caller, anonymous or not, after explicit confirmation',
  async () => {
    for (const is_anonymous of [true, false]) {
      const deleted: [string, string][] = [];
      const deps: DeleteIdentityDeps = {
        deleteIdentity: async (id, s) => void deleted.push([id, s]),
      };
      const res = await createDeleteIdentity(deps)(
        post('http://localhost/delete-identity', { confirm: true }, { sub: TARGET, is_anonymous }),
      );
      assertEquals(res.status, 200);
      assertEquals(await res.json(), { deleted: true });
      assertEquals(deleted, [[TARGET, 'app']]);
    }
  },
);

Deno.test('delete-identity needs confirm: true and a caller', async () => {
  const deleted: string[] = [];
  const deps: DeleteIdentityDeps = { deleteIdentity: async (id) => void deleted.push(id) };
  for (const [body, claims] of [
    [{}, { sub: TARGET }],
    [{ confirm: false }, { sub: TARGET }],
    [{ confirm: 'yes' }, { sub: TARGET }],
    [{ confirm: true }, null],
  ] as const) {
    const res = await createDeleteIdentity(deps)(
      post('http://localhost/delete-identity', body, claims),
    );
    assert(res.status >= 400, JSON.stringify(body));
  }
  assertEquals(deleted.length, 0);
});

// web-deletion -----------------------------------------------------------------------------

function webDeps(over: Partial<WebDeletionDeps> = {}) {
  const log: string[] = [];
  let wrong = 0;
  let requests = 0;
  const deps: WebDeletionDeps = {
    hashEmail: async (e) => `h(${e})`,
    takeRequest: async (h) => {
      log.push(`take ${h}`);
      return ++requests > 5 ? 1800 : null;
    },
    locked: async () => (wrong >= 5 ? 0 : null),
    recordWrong: async (h) => {
      log.push(`wrong ${h}`);
      wrong++;
    },
    sendCode: async (email) => void log.push(`send ${email}`),
    verifyCode: async (email, code) => (code === '12345678' ? { id: TARGET, email } : null),
    deleteIdentity: async (id, source) => void log.push(`delete ${id} ${source}`),
    allowedOrigin: 'https://deletion.example',
    ...over,
  };
  return { deps, log };
}
const web = (body: unknown, headers: Record<string, string> = {}) =>
  post('http://localhost/web-deletion', body, null, {
    origin: 'https://deletion.example',
    ...headers,
  });

Deno.test('web-deletion sends a code, then deletes on the right code (FR-049)', async () => {
  const { deps, log } = webDeps();
  const handler = createWebDeletion(deps);
  const sent = await handler(web({ email: ' Learner@Example.com ' }));
  assertEquals(sent.status, 200);
  assertEquals(await sent.json(), { sent: true });
  assertEquals(sent.headers.get('access-control-allow-origin'), 'https://deletion.example');
  const done = await handler(web({ email: 'learner@example.com', code: '12345678' }));
  assertEquals(done.status, 200);
  assertEquals(await done.json(), { deleted: true });
  assertEquals(log, [
    'take h(learner@example.com)',
    'send learner@example.com',
    `delete ${TARGET} web`,
  ]);
});

Deno.test('web-deletion does not reveal whether an account exists', async () => {
  const { deps } = webDeps({
    sendCode: async () => {
      throw new Error('no such user');
    },
  });
  const res = await createWebDeletion(deps)(web({ email: 'nobody@example.com' }));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { sent: true });
});

Deno.test('web-deletion rate-limits code requests and wrong codes', async () => {
  const { deps, log } = webDeps();
  const handler = createWebDeletion(deps);
  for (let i = 0; i < 5; i++) assertEquals((await handler(web({ email: 'a@b.co' }))).status, 200);
  const limited = await handler(web({ email: 'a@b.co' }));
  assertEquals(limited.status, 429);
  const body = await limited.json();
  assertEquals(body.error.code, 'RATE_LIMITED');
  assertEquals(body.error.retryAfterSeconds, 1800);

  for (let i = 0; i < 5; i++) {
    const res = await handler(web({ email: 'a@b.co', code: '00000000' }));
    assertEquals(res.status, 400);
    assertEquals((await res.json()).error.details, [{ path: ['code'], code: 'invalid_code' }]);
  }
  const locked = await handler(web({ email: 'a@b.co', code: '12345678' }));
  assertEquals(locked.status, 429, 'the right code is refused once the code is locked');
  assert(!log.some((l) => l.startsWith('delete')));
});

Deno.test('web-deletion answers CORS preflight only for its page', async () => {
  const { deps } = webDeps();
  const handler = createWebDeletion(deps);
  const ok = await handler(
    new Request('http://localhost/web-deletion', {
      method: 'OPTIONS',
      headers: { origin: 'https://deletion.example' },
    }),
  );
  assertEquals(ok.status, 204);
  assertEquals(ok.headers.get('access-control-allow-origin'), 'https://deletion.example');
  const other = await handler(web({ email: 'a@b.co' }, { origin: 'https://evil.example' }));
  assertEquals(other.headers.get('access-control-allow-origin'), null);
});

Deno.test('web-deletion validates its input', async () => {
  const { deps, log } = webDeps();
  for (const body of [{}, { email: 'not-an-email' }, { email: 'a@b.co', code: 'abc' }, { x: 1 }]) {
    const res = await createWebDeletion(deps)(web(body));
    assertEquals(res.status, 400, JSON.stringify(body));
  }
  assertEquals(log.length, 0);
});

// support-recover --------------------------------------------------------------------------

function supportDeps(over: Partial<SupportRecoverDeps> = {}) {
  const log: string[] = [];
  const deps: SupportRecoverDeps = {
    findRequest: async (id) =>
      id === 'aaaaaaaa-1111-4111-8111-111111111111' ? { status: 'open' } : null,
    setEmail: async (identityId, email) => {
      log.push(`email ${identityId} ${email}`);
      return identityId === TARGET;
    },
    resolve: async (requestId, identityId, by) =>
      void log.push(`resolve ${requestId} ${identityId} ${by}`),
    ...over,
  };
  return { deps, log };
}
const recover = (body: unknown, role: string | undefined) =>
  post('http://localhost/support-recover', body, { sub: ADMIN, app_metadata: { role } });
const recoverBody = {
  requestId: 'aaaaaaaa-1111-4111-8111-111111111111',
  verifiedIdentityId: TARGET,
  newEmail: 'new@example.com',
};

Deno.test('support-recover (admin) moves the account to the new email and records it', async () => {
  const { deps, log } = supportDeps();
  const res = await createSupportRecover(deps)(recover(recoverBody, 'admin'));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true });
  assertEquals(log, [
    `email ${TARGET} new@example.com`,
    `resolve ${recoverBody.requestId} ${TARGET} ${ADMIN}`,
  ]);
});

Deno.test('support-recover is admin only', async () => {
  for (const role of [undefined, 'learner', 'reviewer']) {
    const { deps, log } = supportDeps();
    const res = await createSupportRecover(deps)(recover(recoverBody, role));
    assertEquals(res.status, 403, String(role));
    assertEquals(log.length, 0);
  }
});

Deno.test(
  'support-recover: unknown request or identity is NOT_FOUND; a closed one CONFLICT',
  async () => {
    const unknownRequest = await createSupportRecover(supportDeps().deps)(
      recover({ ...recoverBody, requestId: 'bbbbbbbb-1111-4111-8111-111111111111' }, 'admin'),
    );
    assertEquals(unknownRequest.status, 404);
    const unknownIdentity = await createSupportRecover(supportDeps().deps)(
      recover({ ...recoverBody, verifiedIdentityId: ANON }, 'admin'),
    );
    assertEquals(unknownIdentity.status, 404);
    const closed = await createSupportRecover(
      supportDeps({ findRequest: async () => ({ status: 'resolved' }) }).deps,
    )(recover(recoverBody, 'admin'));
    assertEquals(closed.status, 409);
  },
);

// SQL: merge_identity and delete_identity against the local database ------------------------

class Rollback extends Error {
  constructor(readonly result: unknown) {
    super('rollback');
  }
}

async function inRolledBackTx<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
  try {
    return await sql
      .begin(async (tx) => {
        throw new Rollback(await fn(tx));
      })
      .catch((e) => {
        if (e instanceof Rollback) return e.result as T;
        throw e;
      });
  } finally {
    await sql.end();
  }
}

type Tx = postgres.TransactionSql;
const json = (tx: Tx, v: unknown) => tx.json(v as postgres.JSONValue);

async function learner(tx: Tx, id: string, anonymous: boolean) {
  await tx`insert into auth.users (id, aud, role, is_anonymous)
    values (${id}, 'authenticated', 'authenticated', ${anonymous})`;
}
async function asUser<T>(tx: Tx, id: string, anonymous: boolean, fn: () => Promise<T>) {
  await tx`set local role authenticated`;
  await tx`select set_config('request.jwt.claims', ${JSON.stringify({
    sub: id,
    role: 'authenticated',
    is_anonymous: anonymous,
  })}, true)`;
  try {
    return await fn();
  } finally {
    await tx`reset role`;
  }
}
const register = (tx: Tx, band: string) =>
  tx`select public.register_identity(${json(tx, {
    ageBand: band,
    agePolicyVersion: '1.0.0',
    country: 'GB',
    deviceId: 'dev-a',
    reinstallSafe: true,
  })})`;
const push = (tx: Tx, ops: SyncOp[]) => tx`select public.sync_push(${json(tx, { ops })})`;
const pullOf = async (tx: Tx, id: string) =>
  asUser(tx, id, false, async () => (await tx`select public.sync_pull(null) as p`)[0]!.p);

Deno.test({
  name: 'merge_identity: anonymous progress merged into the account, nothing lost or duplicated, anonymous identity removed',
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const accountOps = [
      op(1, { kind: 'completeLesson', lessonId: 'l1' }, 50, 'dev-b'),
      op(2, { kind: 'putSetting', key: 'theme', value: 'light' }, 51, 'dev-b'),
      op(3, { kind: 'putAttempt', lessonId: 'l2', state: { v: 1, position: 1 } }, 52, 'dev-b'),
    ];
    const anonSynced = [
      op(11, { kind: 'completeLesson', lessonId: 'l1' }, 10),
      op(12, { kind: 'unlockLesson', lessonId: 'l2' }, 11),
      op(13, { kind: 'putSetting', key: 'theme', value: 'dark' }, 60),
      op(
        14,
        {
          kind: 'recordItemOutcomes',
          courseId: 'c1',
          lessonId: 'l1',
          exerciseId: 'e1',
          inputKind: 'typed',
          items: [
            {
              outcomeId: '0190a000-0000-7000-8000-0000000000a1',
              learningItemId: 'li.1',
              outcome: 'incorrect',
              dimensionIds: ['tone'],
            },
          ],
        },
        12,
      ),
    ];
    // Not yet synced when the learner signed in: sent with the merge request (FR-045).
    const anonUnsynced = [
      op(21, { kind: 'completeLesson', lessonId: 'l2' }, 70),
      op(22, { kind: 'putAttempt', lessonId: 'l2', state: null }, 71),
      // An op the anonymous identity already applied, sent again: never duplicated.
      anonSynced[3]!,
    ];

    const result = await inRolledBackTx(async (tx) => {
      await learner(tx, TARGET, false);
      await learner(tx, ANON, true);
      await asUser(tx, TARGET, false, async () => {
        await register(tx, 'adult');
        await push(tx, accountOps);
      });
      await asUser(tx, ANON, true, async () => {
        await register(tx, 'adult');
        await push(tx, anonSynced);
      });
      await tx`set local role service_role`;
      await tx`select public.merge_identity(${ANON}, ${TARGET}, ${json(tx, anonUnsynced)})`;
      // Merging again (a retried request) changes nothing.
      const again = await tx
        .savepoint((sp) => sp`select public.merge_identity(${ANON}, ${TARGET}, '[]'::jsonb)`)
        .then(() => 'ok')
        .catch((e) => String(e.message));
      await tx`reset role`;
      const anonRows = await tx`select
        (select count(*) from public.learner_identities where id = ${ANON})
        + (select count(*) from public.lesson_completions where identity_id = ${ANON})
        + (select count(*) from public.learning_item_outcomes where identity_id = ${ANON})
        + (select count(*) from auth.users where id = ${ANON}) as n`;
      return { pulled: await pullOf(tx, TARGET), anonRows: Number(anonRows[0]!.n), again };
    });

    const expected = applyOps(EMPTY_PROGRESS, [...accountOps, ...anonSynced, ...anonUnsynced]);
    const p = result.pulled as {
      completions: { lessonId: string; hlc: string }[];
      unlocks: { lessonId: string; hlc: string }[];
      attempts: { lessonId: string; state: unknown; hlc: string }[];
      settings: { key: string; value: unknown; hlc: string }[];
      itemOutcomes: { outcomeId: string }[];
    };
    assertEquals(
      Object.fromEntries(p.completions.map((c) => [c.lessonId, c.hlc])),
      expected.completions,
    );
    assertEquals(Object.fromEntries(p.unlocks.map((c) => [c.lessonId, c.hlc])), expected.unlocks);
    assertEquals(
      Object.fromEntries(p.attempts.map((a) => [a.lessonId, { state: a.state, hlc: a.hlc }])),
      expected.attempts,
    );
    assertEquals(
      Object.fromEntries(p.settings.map((s) => [s.key, { value: s.value, hlc: s.hlc }])),
      expected.settings,
    );
    assertEquals(
      p.itemOutcomes.map((o) => o.outcomeId),
      Object.keys(expected.itemOutcomes),
    );
    assertEquals(result.anonRows, 0, 'the anonymous identity and its rows are gone');
    assertEquals(result.again, 'NOT_FOUND', 'a second merge finds no anonymous identity');
  },
});

Deno.test({
  name: 'merge_identity agrees with the engine merge for random op logs',
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const body = fc.oneof(
      fc.record({
        kind: fc.constantFrom('completeLesson', 'unlockLesson'),
        lessonId: fc.constantFrom('l1', 'l2'),
      }),
      fc.record({
        kind: fc.constant('putSetting'),
        key: fc.constantFrom('theme', 'wifiOnly'),
        value: fc.constantFrom('a', 'b', true),
      }),
      fc.record({
        kind: fc.constant('putAttempt'),
        lessonId: fc.constantFrom('l1', 'l2'),
        state: fc.oneof(fc.constant(null), fc.record({ v: fc.constant(1), position: fc.nat(9) })),
      }),
    );
    const log = (dev: string) =>
      fc
        .array(fc.tuple(fc.uuid({ version: 7 }), fc.nat(40), body), { maxLength: 8 })
        .map((rows) => {
          let clock = HLC_ZERO;
          return rows.map(([opId, wall, b]) => {
            clock = hlcNow(clock, wall, dev);
            return { opId, hlc: clock, deviceId: dev, ...b } as SyncOp;
          });
        });
    const cases = fc.sample(
      fc.record({ account: log('dev-b'), anonSynced: log('dev-a'), split: fc.nat(8) }),
      { numRuns: 25, seed: 20261129 },
    );
    for (const { account, anonSynced, split } of cases) {
      const synced = anonSynced.slice(0, split);
      const unsynced = anonSynced.slice(split);
      const pulled = (await inRolledBackTx(async (tx) => {
        await learner(tx, TARGET, false);
        await learner(tx, ANON, true);
        await asUser(tx, TARGET, false, async () => {
          await register(tx, 'adult');
          if (account.length) await push(tx, account);
        });
        await asUser(tx, ANON, true, async () => {
          await register(tx, 'adult');
          if (synced.length) await push(tx, synced);
        });
        await tx`set local role service_role`;
        await tx`select public.merge_identity(${ANON}, ${TARGET}, ${json(tx, unsynced)})`;
        await tx`reset role`;
        return pullOf(tx, TARGET);
      })) as {
        completions: { lessonId: string; hlc: string }[];
        attempts: { lessonId: string; state: unknown; hlc: string }[];
        settings: { key: string; value: unknown; hlc: string }[];
      };
      const expected = applyOps(EMPTY_PROGRESS, [...account, ...anonSynced]);
      assertEquals(
        Object.fromEntries(pulled.completions.map((c) => [c.lessonId, c.hlc])),
        expected.completions,
      );
      assertEquals(
        Object.fromEntries(
          pulled.attempts.map((a) => [a.lessonId, { state: a.state, hlc: a.hlc }]),
        ),
        expected.attempts,
      );
      assertEquals(
        Object.fromEntries(pulled.settings.map((s) => [s.key, { value: s.value, hlc: s.hlc }])),
        expected.settings,
      );
    }
  },
});

Deno.test({
  name: 'merge_identity creates the account identity from the anonymous one when it has none',
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const row = await inRolledBackTx(async (tx) => {
      await learner(tx, TARGET, false);
      await learner(tx, ANON, true);
      await asUser(tx, ANON, true, () => register(tx, '13-17'));
      await tx`set local role service_role`;
      await tx`select public.merge_identity(${ANON}, ${TARGET}, '[]'::jsonb)`;
      await tx`reset role`;
      return (await tx`select age_band from public.learner_identities where id = ${TARGET}`)[0];
    });
    assertEquals(row, { age_band: '13-17' }, 'a new account keeps the anonymous age band');
  },
});

Deno.test({
  name: 'merge_identity rejects an invalid op and applies nothing',
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const out = await inRolledBackTx(async (tx) => {
      await learner(tx, TARGET, false);
      await learner(tx, ANON, true);
      await asUser(tx, ANON, true, () => register(tx, 'adult'));
      await asUser(tx, TARGET, false, () => register(tx, 'adult'));
      await tx`set local role service_role`;
      const err = await tx
        .savepoint(
          (sp) =>
            sp`select public.merge_identity(${ANON}, ${TARGET}, ${json(sp, [
              { ...op(1, { kind: 'completeLesson', lessonId: 'l1' }), text: 'ọmọ' },
            ])})`,
        )
        .then(() => 'ok')
        .catch((e) => String(e.message));
      await tx`reset role`;
      const anon =
        await tx`select count(*)::int as n from public.learner_identities where id = ${ANON}`;
      return { err, anon: anon[0]!.n };
    });
    assertEquals(out, { err: 'VALIDATION', anon: 1 });
  },
});
