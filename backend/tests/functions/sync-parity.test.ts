// T074: parity between the server's sync_push/sync_pull (0004_sync_rpc.sql) and the engine merge
// (engine/src/sync/merge.ts). Random op logs from several devices are pushed in random batches,
// shuffled and partly repeated; what sync_pull returns must equal applyOps over the same ops.
//
// It talks to the local Postgres directly (CI starts only Postgres) as the `authenticated` role
// with a learner's JWT claims, inside a transaction that is always rolled back. The engine's sync
// modules import nothing else, so Deno loads them through the `@soro/engine/sync/` import map entry. Set
// SORO_TEST_DB_URL to use another local database.
import { assertEquals } from '@std/assert';
import fc from 'fast-check';
import postgres from 'postgres';
import { HLC_ZERO, hlcNow } from '@soro/engine/sync/hlc.ts';
import {
  applyOps,
  EMPTY_PROGRESS,
  type ProgressState,
  type SyncOp,
} from '@soro/engine/sync/merge.ts';
// A real Session.serialize() output, `missed` included (T270; checked by
// tools/tests/attempt-state-sync.test.ts).
import serializedAttempt from '../fixtures/attempt-state.json' with { type: 'json' };

const DB_URL =
  Deno.env.get('SORO_TEST_DB_URL') ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

type Body =
  | { kind: 'completeLesson' | 'unlockLesson'; lessonId: string }
  | { kind: 'putAttempt'; lessonId: string; state: unknown }
  | { kind: 'putSetting'; key: string; value: unknown }
  | {
      kind: 'recordItemOutcomes';
      courseId: string;
      lessonId: string;
      exerciseId: string;
      inputKind: 'typed' | 'tiles' | 'selected' | 'spoken';
      items: {
        outcomeId: string;
        learningItemId: string;
        outcome: string;
        dimensionIds: string[];
      }[];
    };

const lesson = fc.constantFrom('l1', 'l2', 'l3');
const arbBody: fc.Arbitrary<Body> = fc.oneof(
  fc.record({ kind: fc.constantFrom('completeLesson', 'unlockLesson'), lessonId: lesson }),
  fc.record({
    kind: fc.constant('putAttempt'),
    lessonId: lesson,
    state: fc.oneof(
      fc.constant(null),
      fc.record({ v: fc.constant(1), position: fc.nat(20), queue: fc.subarray(['e1', 'e2']) }),
      fc.constant(serializedAttempt),
    ),
  }),
  fc.record({
    kind: fc.constant('putSetting'),
    key: fc.constantFrom('theme', 'wifiOnly', 'micConsent'),
    value: fc.oneof(fc.boolean(), fc.constantFrom('system', 'light', 'dark')),
  }),
  fc.record({
    kind: fc.constant('recordItemOutcomes'),
    courseId: fc.constant('c1'),
    lessonId: lesson,
    exerciseId: fc.constantFrom('e1', 'e2'),
    inputKind: fc.constantFrom('typed', 'tiles', 'selected', 'spoken'),
    items: fc.array(
      fc.record({
        outcomeId: fc.uuid({ version: 7 }),
        learningItemId: fc.constantFrom('li.1', 'li.2'),
        outcome: fc.constantFrom('correct', 'acceptedWithDifferences', 'incorrect', 'skipped'),
        dimensionIds: fc.subarray(['tone', 'underdot']),
      }),
      { minLength: 1, maxLength: 3 },
    ),
  }),
);

/** Ops as real devices make them: each device's clock is strictly monotonic. */
const arbLog = fc
  .array(
    fc.tuple(fc.uuid({ version: 7 }), fc.constantFrom('dev-a', 'dev-b'), fc.nat(50), arbBody),
    { maxLength: 30 },
  )
  .map((rows) => {
    const clocks = new Map<string, string>();
    return rows.map(([opId, deviceId, wall, body]) => {
      const hlc = hlcNow(clocks.get(deviceId) ?? HLC_ZERO, wall, deviceId);
      clocks.set(deviceId, hlc);
      return { opId, deviceId, hlc, ...body } as SyncOp;
    });
  });

const arbCase = arbLog.chain((ops) =>
  fc.record({
    ops: fc.constant(ops),
    order: fc.shuffledSubarray(ops, { minLength: ops.length, maxLength: ops.length }),
    repeat: fc.subarray(ops),
    batch: fc.integer({ min: 1, max: 7 }),
  }),
);

type Pulled = {
  completions: { lessonId: string; hlc: string }[];
  unlocks: { lessonId: string; hlc: string }[];
  attempts: { lessonId: string; state: unknown; hlc: string }[];
  settings: { key: string; value: unknown; hlc: string }[];
  itemOutcomes: ProgressState['itemOutcomes'][string][];
};

function toState(p: Pulled): ProgressState {
  return {
    completions: Object.fromEntries(p.completions.map((c) => [c.lessonId, c.hlc])),
    unlocks: Object.fromEntries(p.unlocks.map((c) => [c.lessonId, c.hlc])),
    attempts: Object.fromEntries(
      p.attempts.map((a) => [a.lessonId, { state: a.state, hlc: a.hlc }]),
    ),
    settings: Object.fromEntries(p.settings.map((s) => [s.key, { value: s.value, hlc: s.hlc }])),
    itemOutcomes: Object.fromEntries(p.itemOutcomes.map((o) => [o.outcomeId, o])),
  };
}

class Rollback extends Error {}

Deno.test({
  name: 'sync_push and sync_pull agree with the engine merge',
  sanitizeResources: false,
  sanitizeOps: false,
  async fn() {
    const sql = postgres(DB_URL, { max: 1, onnotice: () => {} });
    try {
      const samples = fc.sample(arbCase, { numRuns: 60, seed: 20261129 });
      for (const { ops, order, repeat, batch } of samples) {
        const pulled = await sql
          .begin(async (tx) => {
            const uid = crypto.randomUUID();
            await tx`insert into auth.users (id, aud, role) values (${uid}, 'authenticated', 'authenticated')`;
            await tx`insert into public.learner_identities (id, age_band, age_policy_version, country)
              values (${uid}, 'adult', '1.0.0', 'GB')`;
            await tx`set local role authenticated`;
            await tx`select set_config('request.jwt.claims', ${JSON.stringify({
              sub: uid,
              role: 'authenticated',
              is_anonymous: true,
            })}, true)`;
            const sent = [...order, ...repeat];
            for (let i = 0; i < sent.length; i += batch) {
              const payload = { ops: sent.slice(i, i + batch) };
              await tx`select public.sync_push(${tx.json(payload as unknown as postgres.JSONValue)})`;
            }
            const [row] = await tx`select public.sync_pull(null) as p`;
            throw Object.assign(new Rollback(), { pulled: row!.p as Pulled });
          })
          .catch((e) => {
            if (e instanceof Rollback) return (e as Rollback & { pulled: Pulled }).pulled;
            throw e;
          });
        assertEquals(toState(pulled), applyOps(EMPTY_PROGRESS, ops));
      }
    } finally {
      await sql.end();
    }
  },
});
